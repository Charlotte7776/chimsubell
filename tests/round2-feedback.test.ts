import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VOICE_GUIDE_KEY, parseVoiceGuide, readVoiceGuide, writeVoiceGuide } from '../src/domain/displayPreferences';
import { DisplaySettingsView } from '../src/components/DisplaySettings';
import { SeniorHomeView, type SeniorHomeViewProps } from '../src/components/SeniorHomeView';
import { ConfirmButton } from '../src/components/ConfirmButton';
import { Skeleton } from '../src/components/Skeleton';
import { LocationConsentDialog } from '../src/components/LocationConsentDialog';
import { BRAND } from '../src/domain/brand';
import type { AIRiskAnalysis } from '../src/types';

const noop = () => {};
const risk = (level: AIRiskAnalysis['level']): AIRiskAnalysis => ({ level, score: level === '판단 보류' ? null : 80, reason: '시험', actions: ['침수·통제 구간에 들어가지 마세요.'] });
const props = (level: AIRiskAnalysis['level'] = '낮음'): SeniorHomeViewProps => ({
  risk: risk(level), disclosure: { pending: false, badges: [], note: '' }, locationLabel: '경남 거제시 고현동', lastUpdated: '14:35',
  rainValue: 0, rainAvailable: true, observation: { now: Date.now() }, onNavigate: noop, onChooseLocation: noop, onGps: noop, onRefresh: noop,
});
const render = (o: Partial<SeniorHomeViewProps> = {}, level?: AIRiskAnalysis['level']) => renderToStaticMarkup(React.createElement(SeniorHomeView, { ...props(level), ...o }));

test('voice guide preference: only the explicit "on" value enables it and storage is optional', () => {
  for (const v of [undefined, null, '', 'true', '1', 'ON', 'off']) assert.equal(parseVoiceGuide(v), false);
  assert.equal(parseVoiceGuide('on'), true);
  assert.equal(readVoiceGuide({ getItem: k => k === VOICE_GUIDE_KEY ? 'on' : null }), true);
  assert.equal(readVoiceGuide({ getItem: () => { throw Error('blocked'); } }), false);
  const writes: Array<[string, string]> = [];
  assert.equal(writeVoiceGuide({ setItem: (k, v) => writes.push([k, v]) }, true), true);
  assert.deepEqual(writes, [[VOICE_GUIDE_KEY, 'on']]);
  assert.equal(writeVoiceGuide(undefined, true), false);
});
test('settings: disability mode sits next to senior mode with vision/hearing presets and detail switches, off by default', () => {
  const a11y = { on: false, vision: false, hearing: false, autoRead: false, vibrate: false, contrast: false };
  const html = renderToStaticMarkup(React.createElement(DisplaySettingsView, { enabled: false, a11y, textScale: 100, onChange: noop, onMaster: noop, onPreset: noop, onFeature: noop, onTextScale: noop, onHome: noop }));
  assert.equal((html.match(/role="switch"/g) || []).length, 2); // 어르신 모드 + 장애인 모드 큰 스위치(어르신 모드처럼)
  assert.match(html, /장애인 모드 꺼짐/); assert.doesNotMatch(html, /보기 어려워요/); assert.doesNotMatch(html, / checked=/);
  assert.match(html, /글자 크기/); assert.match(html, /200%/);
  // 켜면 보기/듣기 어려워요와 세부 설정이 열린다.
  const on = renderToStaticMarkup(React.createElement(DisplaySettingsView, { enabled: false, a11y: { ...a11y, on: true }, onChange: noop, onMaster: noop, onPreset: noop, onFeature: noop, onHome: noop }));
  assert.equal((on.match(/role="switch"/g) || []).length, 7); // 어르신 1 + 큰 스위치 1 + 빠른 설정 2 + 세부 3
  assert.match(on, /보기 어려워요/); assert.match(on, /듣기 어려워요/); assert.match(on, /진동 미리 느껴 보기/);
  // 장애인 모드 설정을 안 넘기면 어르신 모드 스위치만 보인다.
  assert.equal((renderToStaticMarkup(React.createElement(DisplaySettingsView, { enabled: false, onChange: noop, onHome: noop })).match(/role="switch"/g) || []).length, 1);
});
test('senior home: speech button appears only with the voice guide, and 119 only when elevated', () => {
  assert.doesNotMatch(render({}, '위험'), /소리로 듣기/);
  // 서버 렌더에서는 음성 버튼이 비어 있으므로, 음성 안내가 켜졌을 때만 버튼을 끼우는 배선을 소스로 확인한다.
  assert.match(readFileSync('src/components/SeniorHomeView.tsx', 'utf8'), /\{voice && <SeniorSpeechButton auto/);
  assert.match(readFileSync('src/screens/Home.tsx', 'utf8'), /voiceGuide && !initialLoading && <div className="standard-speech"><SeniorSpeechButton auto/);
  assert.match(render({}, '위험'), /tel:119/); assert.doesNotMatch(render({}, '낮음'), /tel:119/);
  assert.match(render({}, '위험'), /위험 제보/); assert.match(render({}, '낮음'), /위험 제보/);
});
test('senior home: pictogram headline follows the stage and never calls low safe', () => {
  assert.match(render({}, '위험'), /침수 위험!/); assert.match(render({}, '경계'), /침수 경계!/);
  assert.match(render({}, '판단 보류'), /판단 보류/); assert.match(render({}, '낮음'), /위험 낮음/); assert.doesNotMatch(render({}, '낮음'), /안전해요|안전합니다/);
  assert.match(render(), /‘낮음’은 안전하다는 뜻이 아니/); assert.match(render(), /공식 안내를 확인/); assert.doesNotMatch(render(), /자료 이용 안내/);
});
test('senior home: initial loading shows a skeleton instead of a stage', () => {
  const html = render({ initialLoading: true }, '위험');
  assert.match(html, /skeleton-card/); assert.match(html, /aria-busy="true"/); assert.doesNotMatch(html, /침수 위험!/);
});
test('skeleton and confirm button render on the server without browser APIs', () => {
  assert.match(renderToStaticMarkup(React.createElement(Skeleton, { lines: 2 })), /role="status"/);
  const html = renderToStaticMarkup(React.createElement(ConfirmButton, { onConfirm: noop, className: 'x', children: '네' }));
  assert.match(html, /confirm-idle/); assert.match(html, />네</); assert.doesNotMatch(html, /disabled/);
});
test('consent dialog asks yes/no in one line and keeps the full transfer notice', () => {
  const html = renderToStaticMarkup(React.createElement(LocationConsentDialog, { onConfirm: noop, onCancel: noop }));
  assert.match(html, /동의하십니까\?/); assert.match(html, /예, 동의합니다/); assert.match(html, /아니요/);
  assert.match(html, /RainPath 서버로 보냅니다/); assert.match(html, /카카오 지도 서비스/); assert.match(html, /<details/);
});
test('brand name is used by the citizen header and the first screen, while internal identifiers stay', () => {
  assert.equal(BRAND.name, '침수벨');
  const nav = readFileSync('src/components/BottomNavigation.tsx', 'utf8'); assert.match(nav, /BRAND\.name/); assert.doesNotMatch(nav, /<Type /);
  assert.match(readFileSync('src/screens/Onboarding.tsx', 'utf8'), /BRAND\.slogan/);
  assert.match(readFileSync('src/domain/displayPreferences.ts', 'utf8'), /rainpath\.display-mode\.v1/);
  assert.match(readFileSync('src/round2.css', 'utf8'), /backdrop-filter:blur/);
});
