// 11-23 휴대폰 확인 의견: (1·2) 설정 글 줄이기, (3) 장애인 모드를 끄면 150% 글자를 원래대로, (4) 자동 읽기 실패 시 알림.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DisplaySettingsView } from '../src/components/DisplaySettings';
import { DEFAULT_ACCESSIBILITY, applyPreset, setMaster } from '../src/domain/accessibilityPrefs';
import { SCALE_BEFORE_VISION_KEY, markManualScale, rememberScaleBeforeVision, scaleAfterVisionOff } from '../src/domain/displayPreferences';

const noop = () => {};
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
const visible = (html: string) => html.replace(/<p class="sr-only"[^>]*>.*?<\/p>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, '');

test('settings text is short: no visible status sentences, short descriptions', () => {
  const off = renderToStaticMarkup(React.createElement(DisplaySettingsView, { enabled: false, a11y: DEFAULT_ACCESSIBILITY, textScale: 100, onChange: noop, onMaster: noop, onPreset: noop, onFeature: noop, onTextScale: noop, onHome: noop }));
  assert.doesNotMatch(visible(off), /전체기능을사용합니다|장애인모드꺼짐|보기·듣기가어려운분/);
  assert.match(off, /role="status"[^>]*>어르신 모드 꺼짐/); // 화면 읽기에는 여전히 알린다
  const prefs = applyPreset(setMaster(DEFAULT_ACCESSIBILITY, true), 'vision', true);
  const on = renderToStaticMarkup(React.createElement(DisplaySettingsView, { enabled: true, a11y: prefs, textScale: 150, onChange: noop, onMaster: noop, onPreset: noop, onFeature: noop, onTextScale: noop, onHome: noop }));
  const text = visible(on);
  assert.doesNotMatch(text, /어떤도움이필요하세요|첫화면자동읽기·단계별진동·글자150%·고대비|119문자신고먼저/);
  assert.match(text, /읽어주기·큰글자/); assert.match(text, /진동·큰경고/);
  // 켠 상태 전체 글자 수가 예전(약 300자)보다 확 줄었다.
  assert.ok(text.length < 230, `visible text ${text.length}`);
});

test('vision bump to 150% is undone when vision or the mode is turned off', () => {
  const s = mem();
  rememberScaleBeforeVision(s, 100);
  assert.equal(scaleAfterVisionOff(s, 150), 100);
  assert.equal(s.m.get(SCALE_BEFORE_VISION_KEY), '');
  // 이미 125%였으면 125%로 돌아간다. 두 번 켜도 처음 크기를 기억한다.
  rememberScaleBeforeVision(s, 125); rememberScaleBeforeVision(s, 150);
  assert.equal(scaleAfterVisionOff(s, 150), 125);
});

test('a size the user picked by hand is kept; legacy 150% from the vision preset goes back to 100%', () => {
  const s = mem();
  rememberScaleBeforeVision(s, 100); markManualScale(s);
  assert.equal(scaleAfterVisionOff(s, 175), 175);
  const legacy = mem(); // 0.3.6 이전에 켠 경우: 기억이 없다
  assert.equal(scaleAfterVisionOff(legacy, 150, true), 100);
  assert.equal(scaleAfterVisionOff(legacy, 150, false), 150); // 듣기만 켰던 사람은 그대로
  assert.equal(scaleAfterVisionOff(legacy, 200, true), 200);
});

test('provider restores the scale on master off and on vision off', () => {
  const src = fs.readFileSync('src/DisplayPreferences.tsx', 'utf8');
  assert.match(src, /if \(!on\) restoreScale\(visionWasOn\)/);
  assert.match(src, /preset === 'vision' && !on\) restoreScale\(true\)/);
  assert.match(src, /markManualScale/);
});

test('auto-read retries once and then tells the user to press the button', () => {
  const src = fs.readFileSync('src/components/SeniorSpeechButton.tsx', 'utf8');
  assert.match(src, /play\(true, 1\)/);
  assert.match(src, /자동으로 읽지 못했어요/);
  assert.match(src, /4000 \+ text\.length \* 250/); // 끝 신호가 안 와도 멈추지 않는다
});
