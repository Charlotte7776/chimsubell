import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { seniorSpeechScript } from '../src/domain/seniorSpeech';
import { SeniorSpeechButton } from '../src/components/SeniorSpeechButton';

const ids = (level: string | undefined, opts = {}) => seniorSpeechScript(level, '경남 거제시 고현동', opts).map(p => p.id);

test('spoken stage matches the on-screen stage and elevated stages tell people to move and call 119', () => {
  assert.deepEqual(ids('위험'), [null, 'level_danger', null, 'shelter_hint', 'act_call']);
  assert.deepEqual(ids('경계'), [null, 'level_warning', null, 'shelter_hint', 'act_call']);
  assert.deepEqual(ids('주의'), [null, 'level_caution', 'act_watch', 'shelter_hint']);
  assert.deepEqual(ids('낮음'), [null, 'level_low', 'act_official', 'shelter_hint']);
});
test('missing or unknown stage is read as pending, never as low', () => {
  for (const level of [undefined, '판단 보류', '알수없음']) assert.equal(ids(level)[1], 'level_pending');
});
test('synthetic demo and offline notices are read first', () => {
  assert.deepEqual(ids('위험', { synthetic: true, offline: true }).slice(0, 2), ['demo_notice', 'offline_notice']);
});
test('location is read with the device voice and blank labels are skipped', () => {
  assert.equal(seniorSpeechScript('위험', '경남 거제시 고현동')[0].text, '경남 거제시 고현동 기준입니다.');
  assert.equal(seniorSpeechScript('위험', '  ')[0].id, 'level_danger');
});
test('speech button renders nothing on the server (no browser audio)', () => {
  assert.equal(renderToStaticMarkup(React.createElement(SeniorSpeechButton, { parts: seniorSpeechScript('위험', '거제') })), '');
});
