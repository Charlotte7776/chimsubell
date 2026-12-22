import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dataReception } from '../src/domain/dataReception';
import { routePresentation } from '../src/domain/routePresentation';
import { DataReceptionView, receiptTime } from '../src/components/DataReceptionCard';
import { RiskFactorList } from '../src/components/RiskEvidence';
import type { LiveSnapshot } from '../src/types';

const now = Date.parse('2026-10-14T01:00:00Z'), at = new Date(now).toISOString();
const snapshot = (): LiveSnapshot => ({
  location: { lat: 34.8806, lng: 128.6211, address: '기본 조회 지점' }, updatedAt: at,
  weather: { ok: true, observedAt: at, currentRainfall: 0, expectedRainfall1h: 0 },
  river: { ok: true, observedAt: at, waterLevel: 0, basinMatched: false, thresholdAvailable: false },
  traffic: { ok: true, fetchedAt: at, items: [], totalCount: 176 },
  shelters: { ok: true, fetchedAt: at, items: [] },
  radar: { ok: true, connected: true, dataAvailable: true, width: 2305, height: 2881, observedAt: at, receivedAt: at },
});
test('UI initial waiting is not treated as receipt or a configured key', () => {
  const feeds = dataReception(null, now); assert.equal(feeds.length, 5);
  assert.ok(feeds.every(feed => feed.state === 'waiting'));
});
test('UI zero UTIC reports are valid receipt but never a safe claim', () => {
  const feed = dataReception(snapshot(), now).find(feed => feed.id === 'traffic')!;
  assert.equal(feed.state, 'received'); assert.match(feed.detail, /0건/); assert.match(feed.detail, /안전을 보장하지/);
});
test('UI receipt time uses original data timestamp, not snapshot updatedAt', () => {
  const data = snapshot(); data.traffic!.fetchedAt = new Date(now - 11 * 60000).toISOString();
  assert.equal(dataReception(data, now).find(feed => feed.id === 'traffic')!.state, 'stale');
});
test('UI missing/future timestamp cannot claim current receipt', () => {
  const data = snapshot(); data.weather.observedAt = undefined; data.river.observedAt = new Date(now + 6 * 60000).toISOString();
  assert.equal(dataReception(data, now)[0].state, 'stale'); assert.equal(dataReception(data, now)[1].state, 'stale');
});
test('UI missing upstream stays missing and cached offline data stays stale', () => {
  const data = snapshot(); data.river.ok = false;
  assert.equal(dataReception(data, now)[1].state, 'missing');
  assert.equal(dataReception(data, now, true)[2].state, 'stale');
});
test('UI received water without basin/threshold verification is not scored', () => {
  const feed = dataReception(snapshot(), now)[1];
  assert.equal(feed.state, 'received'); assert.match(feed.detail, /위험점수에서 제외/);
});
test('UI radar status is separate from the risk index', () => {
  const feeds = dataReception(snapshot(), now); assert.match(feeds[4].detail, /위험점수.*사용하지/);
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds, coverage: 80 }));
  assert.match(html, /5\/5 수신/); assert.match(html, /80%/); assert.match(html, /다른 지표/);
});

test('UI radar HTTP success without a validated grid is not counted as receipt', () => {
  for (const dataAvailable of [false, undefined]) {
    const data = snapshot(); data.radar.dataAvailable = dataAvailable;
    const feeds = dataReception(data, now);
    assert.equal(feeds[4].state, 'missing');
    assert.match(feeds[4].detail, /유효한 격자는 미수신/);
    const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds, coverage: 80, expanded: true }));
    assert.match(html, /4\/5 수신/); assert.doesNotMatch(html, /5\/5 수신/);
  }
});
test('UI synthetic screen never presents live source counts as scenario evidence', () => {
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds: dataReception(snapshot(), now), coverage: 100, synthetic: true }));
  assert.match(html, /합성 시연/); assert.doesNotMatch(html, /5\/5 수신/); assert.doesNotMatch(html, /reception-list/);
});
test('UI missing factor is explicitly excluded, not rendered as zero-risk bar', () => {
  const html = renderToStaticMarkup(React.createElement(RiskFactorList, { factors: [
    { id: 'river', label: '하천', value: '미확인', available: false, score: null, weight: .2, detail: '유역 미확인' },
  ] }));
  assert.match(html, /판단에서 제외/); assert.doesNotMatch(html, /factor-track/);
});
test('UI observed zero factor remains a numeric observation', () => {
  const html = renderToStaticMarkup(React.createElement(RiskFactorList, { factors: [
    { id: 'rain', label: '현재 강수', value: '0 mm/h', available: true, score: 0, weight: .35, detail: '실제 관측' },
  ] }));
  assert.match(html, /환산 0점/); assert.match(html, /factor-track/); assert.doesNotMatch(html, /판단에서 제외/);
});
test('UI route cards preserve candidate/blocked/unknown/unavailable semantics', () => {
  for (const status of ['candidate', 'blocked', 'unverified', 'unavailable'] as const) {
    const result = routePresentation({ status, message: 'test' });
    assert.equal(result.usable, status === 'candidate'); assert.ok(result.title);
  }
  assert.match(routePresentation({ status: 'blocked', message: '' }).title, /검사한 경로 후보/);
});
test('UI expired accepted candidate becomes recheck, not navigable', () => {
  const result = routePresentation({ status: 'candidate', message: '' }, true);
  assert.equal(result.usable, false); assert.match(result.title, /재확인/);
});
test('UI malformed observation date stays unknown', () => {
  assert.equal(receiptTime('invalid'), '시각 미확인'); assert.match(receiptTime('202610141000'), /10/);
});
