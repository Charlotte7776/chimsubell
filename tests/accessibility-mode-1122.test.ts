import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ACCESSIBILITY_KEY, LEGACY_VOICE_KEY, DEFAULT_ACCESSIBILITY, applyPreset, parseAccessibility, readAccessibility, setMaster, writeAccessibility } from '../src/domain/accessibilityPrefs';
import { TEXT_SCALE_KEY, parseTextScale, readTextScale, writeTextScale } from '../src/domain/displayPreferences';
import { shouldVibrate, levelVibrationKey } from '../src/components/useLevelVibration';
import { alertCheckLeads, combinedLight } from '../src/components/AlertCheckCard';
import { Emergency119 } from '../src/components/Emergency119';
import { SeniorHomeView, type SeniorHomeViewProps } from '../src/components/SeniorHomeView';
import { CurrentSituation } from '../src/components/CurrentSituation';
import type { AIRiskAnalysis } from '../src/types';
import type { AlertCheck } from '../src/domain/alertRelevance';

// 11-22 장애인 모드: 큰 스위치 → 보기/듣기 어려워요 + 세부 설정, 글자 크기 100~200%, 진동 분리, 119 전화·문자, 단계 어긋남 수정, 음성 하나로.
const store = (m: Record<string, string>) => ({ getItem: (k: string) => m[k] ?? null });

test('prefs: legacy voice "on" migrates to on + vision + auto read + vibration only when no new value exists', () => {
  assert.deepEqual(readAccessibility(store({ [LEGACY_VOICE_KEY]: 'on' })), { ...DEFAULT_ACCESSIBILITY, on: true, vision: true, autoRead: true, vibrate: true });
  assert.deepEqual(readAccessibility(store({ [LEGACY_VOICE_KEY]: 'off' })), DEFAULT_ACCESSIBILITY);
  assert.deepEqual(readAccessibility(store({ [LEGACY_VOICE_KEY]: 'on', [ACCESSIBILITY_KEY]: JSON.stringify(DEFAULT_ACCESSIBILITY) })), DEFAULT_ACCESSIBILITY);
  assert.deepEqual(readAccessibility({ getItem: () => { throw Error('blocked'); } }), DEFAULT_ACCESSIBILITY);
  assert.equal(parseAccessibility('not json'), null);
  // 첫 판(큰 스위치 없음)으로 저장된 값은 하나라도 켜져 있으면 켜짐
  assert.deepEqual(parseAccessibility(JSON.stringify({ hearing: true, vibrate: true, bigText: true })), { ...DEFAULT_ACCESSIBILITY, on: true, hearing: true, vibrate: true });
  // 큰 스위치가 꺼져 있으면 나머지 값이 남아 있어도 모두 꺼짐
  assert.deepEqual(parseAccessibility(JSON.stringify({ on: false, hearing: true })), DEFAULT_ACCESSIBILITY);
  assert.equal(writeAccessibility({ setItem: () => {} }, DEFAULT_ACCESSIBILITY), true);
  assert.equal(writeAccessibility(undefined, DEFAULT_ACCESSIBILITY), false);
  assert.equal(writeAccessibility({ setItem: () => { throw Error('full'); } }, DEFAULT_ACCESSIBILITY), false);
});

test('master switch: on opens the choices without turning anything on, off clears everything', () => {
  assert.deepEqual(setMaster(DEFAULT_ACCESSIBILITY, true), { ...DEFAULT_ACCESSIBILITY, on: true });
  assert.deepEqual(setMaster({ ...DEFAULT_ACCESSIBILITY, on: true, vision: true, autoRead: true }, false), DEFAULT_ACCESSIBILITY);
});

test('presets: vision and hearing combine; turning one off keeps what the other needs', () => {
  const v = applyPreset(DEFAULT_ACCESSIBILITY, 'vision', true);
  assert.deepEqual(v, { on: true, vision: true, hearing: false, autoRead: true, vibrate: true, contrast: true });
  const h = applyPreset(DEFAULT_ACCESSIBILITY, 'hearing', true);
  assert.deepEqual(h, { ...DEFAULT_ACCESSIBILITY, on: true, hearing: true, vibrate: true }); // 청각은 자동 읽기를 새로 켜지 않는다
  const both = applyPreset(v, 'hearing', true);
  assert.equal(applyPreset(both, 'vision', false).vibrate, true);
  assert.equal(applyPreset(both, 'vision', false).autoRead, false);
  assert.equal(applyPreset(both, 'hearing', false).vibrate, true);
  assert.equal(applyPreset(h, 'hearing', false).vibrate, false);
  assert.equal(applyPreset(h, 'hearing', false).on, true); // 고르기를 꺼도 큰 스위치는 켜진 채
});

test('text scale: only 100/125/150/175/200, default 100, survives blocked storage', () => {
  assert.equal(parseTextScale('200'), 200); assert.equal(parseTextScale('150'), 150);
  for (const bad of ['300', '0', 'abc', null, undefined, '110']) assert.equal(parseTextScale(bad), 100);
  assert.equal(readTextScale(store({ [TEXT_SCALE_KEY]: '175' })), 175);
  assert.equal(readTextScale({ getItem: () => { throw Error('x'); } }), 100);
  const writes: string[] = []; assert.equal(writeTextScale({ setItem: (_k, v) => writes.push(v) }, 200), true); assert.deepEqual(writes, ['200']);
  assert.equal(writeTextScale(undefined, 200), false);
});

test('senior mode and disability mode are independent: switching senior mode never touches accessibility storage', () => {
  const src = readFileSync('src/DisplayPreferences.tsx', 'utf8');
  const senior = src.slice(src.indexOf('const setSeniorMode'), src.indexOf('const update'));
  assert.doesNotMatch(senior, /Accessibility|setA11y/);
});

test('voice: one voice only (no recorded clips mixed with device voice)', () => {
  const src = readFileSync('src/components/SeniorSpeechButton.tsx', 'utf8');
  assert.doesNotMatch(src, /audio\/manifest/);
  // 11-23: 녹음은 '음성 엔진 없음'일 때만, 그리고 그때는 녹음만 쓴다(첫 문장부터 소리가 안 났을 때 처음부터 다시).
  assert.match(src, /if \(r === 'silent' && !heard\)/);
  assert.match(src, /if \(recorded\) \{[\s\S]*?if \(!part\.id\) continue;[\s\S]*?playRecording/);
});

test('vibration: once per area and stage, not for pending, and not for 위험 (the global danger alarm already vibrates)', () => {
  assert.equal(shouldVibrate(null, 'a', '낮음'), true);
  assert.equal(shouldVibrate(levelVibrationKey('a', '낮음'), 'a', '낮음'), false);
  assert.equal(shouldVibrate(levelVibrationKey('a', '낮음'), 'a', '주의'), true);
  assert.equal(shouldVibrate(levelVibrationKey('a', '주의'), 'b', '주의'), true);
  assert.equal(shouldVibrate(null, 'a', '경계'), true);
  assert.equal(shouldVibrate(null, 'a', '위험'), false);
  assert.equal(shouldVibrate(null, 'a', '판단 보류'), false);
});

const risk = (level: AIRiskAnalysis['level']): AIRiskAnalysis => ({ level, score: 80, reason: '시험', actions: ['침수·통제 구간에 들어가지 마세요.'] });
const check = (level: '위험' | '주의'): AlertCheck => ({ state: 'triggered', level, action: level === '위험' ? '지금 대피하세요' : '지하차도를 피하세요', brief: '시험 문자', why: ['시험'], matches: [] } as unknown as AlertCheck);

test('stage mismatch: a 주의 alert check never shows a 주의 headline over a higher 위험/경계 base stage', () => {
  assert.equal(alertCheckLeads(risk('위험'), check('주의')), false);
  assert.equal(alertCheckLeads(risk('경계'), check('주의')), false);
  assert.equal(alertCheckLeads(risk('낮음'), check('주의')), true);
  assert.equal(alertCheckLeads(risk('낮음'), check('위험')), true);
  assert.equal(combinedLight(risk('위험'), check('주의')), '위험');
  const disclosure = { pending: false, badges: [], note: '' };
  const html = renderToStaticMarkup(React.createElement(CurrentSituation, { risk: risk('위험'), disclosure, check: check('주의') }));
  assert.doesNotMatch(html, /지하차도를 피하세요/); assert.match(html, /왜 그런가요/);
  const senior = renderToStaticMarkup(React.createElement(SeniorHomeView, { risk: risk('위험'), disclosure, alertCheck: check('주의'), locationLabel: '거제', lastUpdated: '', rainValue: 0, rainAvailable: true, observation: { now: Date.now() }, onNavigate() {}, onChooseLocation() {}, onGps() {}, onRefresh() {} } as SeniorHomeViewProps));
  assert.match(senior, /침수 위험!/); assert.doesNotMatch(senior, /주의하세요/);
});

test('119: call and text side by side; hearing puts text first; no location is inserted automatically; always reachable from 더보기', () => {
  const normal = renderToStaticMarkup(React.createElement(Emergency119));
  assert.ok(normal.indexOf('tel:119') < normal.indexOf('sms:119'));
  const hearing = renderToStaticMarkup(React.createElement(Emergency119, { smsFirst: true }));
  assert.ok(hearing.indexOf('sms:119') < hearing.indexOf('tel:119'));
  assert.doesNotMatch(hearing, /body=/);
  assert.match(readFileSync('src/screens/More.tsx', 'utf8'), /className="more-emergency"[\s\S]*<Emergency119/);
});
