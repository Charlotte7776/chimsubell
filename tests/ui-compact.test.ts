import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { homeDisclosure, riverObservationLabel } from '../src/domain/homePresentation';
import { HomeRiskCard } from '../src/components/HomeRiskCard';
import { facilityStatusLabel } from '../src/domain/facilityPresentation';
import { routePresentation } from '../src/domain/routePresentation';
import { dataReception } from '../src/domain/dataReception';
import { DataReceptionView } from '../src/components/DataReceptionCard';
import type { AIRiskAnalysis, LiveSnapshot } from '../src/types';

const now = Date.parse('2026-10-14T04:00:00Z'), at = new Date(now).toISOString();
const risk = (): AIRiskAnalysis => ({
  level: '낮음', score: 0, coverage: 80, reason: '시험', actions: ['현장 통제를 확인하세요.'],
  factors: ['rain', 'forecast', 'river', 'traffic'].map(id => ({
    id, label: id, value: '0', score: id === 'river' ? null : 0, weight: .25, available: id !== 'river', detail: '시험',
  })),
});
const snapshot = (): LiveSnapshot => ({
  location: { lat: 34.8806, lng: 128.6211, address: '시험 기본 조회' }, updatedAt: at,
  weather: { ok: true, observedAt: at, currentRainfall: 0, expectedRainfall1h: 0 },
  river: { ok: false }, traffic: { ok: true, fetchedAt: at, items: [] },
  shelters: { ok: true, fetchedAt: at, items: [] }, radar: { ok: true, connected: true, dataAvailable: true, width: 2305, height: 2881, observedAt: at, receivedAt: at },
});

test('compact UI initial query is waiting, not a failed or safe assessment', () => {
  const disclosure = homeDisclosure({ risk: risk(), snapshot: null, loading: true, now });
  assert.equal(disclosure.pending, true); assert.deepEqual(disclosure.badges, ['기관 자료 조회 중']);
  assert.match(disclosure.note, /확정할 수 없/);
});
test('compact UI missing water is shown next to low level without changing the score', () => {
  const value = risk(), before = JSON.stringify(value);
  const disclosure = homeDisclosure({ risk: value, snapshot: snapshot(), now });
  assert.deepEqual(disclosure.badges, ['수위 미수신']); assert.match(disclosure.note, /안전을 보장하지/);
  assert.equal(JSON.stringify(value), before);
  const html = renderToStaticMarkup(React.createElement(HomeRiskCard, { risk: value, disclosure, lastUpdated: '13:00' }));
  assert.match(html, /<h1>낮음<\/h1>/); assert.match(html, /수위 미수신/); assert.match(html, /지금 확인할 일/);
  assert.doesNotMatch(html, /<h1>안전/);
});
test('compact UI received water without basin/threshold is not called missing or confirmed', () => {
  const data = snapshot(); data.river = { ok: true, observedAt: at, waterLevel: 2, basinMatched: false, thresholdAvailable: false };
  const disclosure = homeDisclosure({ risk: risk(), snapshot: data, now });
  assert.deepEqual(disclosure.badges, ['수위 기준·유역 미확인']);
});
test('compact UI stale water is labelled delayed, not current', () => {
  const data = snapshot(); data.river = { ok: true, waterLevel: 2, observedAt: new Date(now - 61 * 60000).toISOString() };
  assert.deepEqual(homeDisclosure({ risk: risk(), snapshot: data, now }).badges, ['수위 지연·시각 미확인']);
});
test('compact UI absent water value is explicitly unknown', () => {
  const data = snapshot(); data.river = { ok: true, observedAt: at };
  assert.deepEqual(homeDisclosure({ risk: risk(), snapshot: data, now }).badges, ['수위 값 미확인']);
});
test('compact UI transport outage adds warning without inventing a road closure', () => {
  const value = risk(); value.factors!.find(factor => factor.id === 'traffic')!.available = false;
  const data = snapshot(); data.traffic!.ok = false;
  assert.deepEqual(homeDisclosure({ risk: value, snapshot: data, now }).badges, ['수위 미수신', '도로 정보 미수신']);
});
test('compact UI offline does not claim current connected sources', () => {
  const disclosure = homeDisclosure({ risk: risk(), snapshot: snapshot(), offline: true, now });
  assert.deepEqual(disclosure.badges, ['네트워크 끊김']); assert.match(disclosure.note, /최신 정보를 확인할 수 없/);
});
test('compact UI synthetic scenario never inherits live missing-source badges', () => {
  const disclosure = homeDisclosure({ risk: risk(), snapshot: null, synthetic: true, loading: true, now });
  assert.deepEqual(disclosure.badges, ['합성 시연']); assert.equal(disclosure.pending, false);
});
test('compact UI high observed risk and action remain prominent despite missing feeds', () => {
  const value = risk(); value.level = '위험'; value.score = 90; value.actions = ['침수·통제 구간 진입을 피하세요.'];
  const html = renderToStaticMarkup(React.createElement(HomeRiskCard, { risk: value, disclosure: homeDisclosure({ risk: value, snapshot: snapshot(), now }), lastUpdated: '13:00' }));
  assert.match(html, /<h1>위험<\/h1>/); assert.match(html, /침수·통제 구간 진입을 피하세요/); assert.match(html, /수위 미수신/);
});
test('compact UI initial per-source loading does not fabricate partial completion', () => {
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds: dataReception(null, now), coverage: 0, loading: true }));
  assert.match(html, /기관 자료 확인 중/); assert.match(html, /조회 중/); assert.match(html, /아직 수신 완료가 아닙니다/);
  assert.doesNotMatch(html, /0\/5 수신/);
});
test('compact UI refresh preserves real cached receipt instead of changing to waiting', () => {
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds: dataReception(snapshot(), now), coverage: 80, loading: true }));
  assert.match(html, /4\/5 수신/); assert.doesNotMatch(html, /아직 수신 완료가 아닙니다/);
});
test('compact UI opening labels preserve closed/congested/open states', () => {
  assert.equal(facilityStatusLabel('운영정보 미제공'), '개방 미확인');
  for (const state of ['폐쇄', '혼잡', '운영중'] as const) assert.equal(facilityStatusLabel(state), state);
});
test('compact UI successful inspection is explicitly a conditional candidate', () => {
  const result = routePresentation({ status: 'candidate', message: '시험' });
  assert.equal(result.title, '조건부 경로 후보'); assert.equal(result.usable, true);
  assert.equal(routePresentation({ status: 'candidate', message: '' }, true).usable, false);
});
test('compact UI water observation never equates a below-threshold gauge with local safety', () => {
  assert.equal(riverObservationLabel('안전', false), '관심 기준 미만 · 지역 판단 제외');
  assert.equal(riverObservationLabel('안전', true), '관심 기준 미만');
  assert.equal(riverObservationLabel('경계', true), '기준수위 경계');
  assert.equal(riverObservationLabel(undefined, true), '기준수위 미확인');
  assert.equal(riverObservationLabel('안전', false, true), '시연 · 관심 기준 미만');
});
