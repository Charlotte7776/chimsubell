import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardMetric, DashboardRiskSummary, DashboardSources } from '../src/components/DashboardCards';
import { homeDisclosure } from '../src/domain/homePresentation';
import { dataReception } from '../src/domain/dataReception';
import type { AIRiskAnalysis, LiveSnapshot } from '../src/types';

const now = Date.parse('2026-10-15T05:00:00Z'), at = new Date(now).toISOString();
const noop = () => {};
const snapshot = (): LiveSnapshot => ({
  location: { lat: 34.8806, lng: 128.6211, address: 'synthetic unit test' }, updatedAt: at,
  weather: { ok: true, observedAt: at, currentRainfall: 0, expectedRainfall1h: 0 },
  river: { ok: true, observedAt: at, waterLevel: 1.4, basinMatched: false, thresholdAvailable: true },
  traffic: { ok: true, fetchedAt: at, items: [], totalCount: 30 },
  shelters: { ok: true, fetchedAt: at, items: [] }, radar: { ok: true, connected: true, dataAvailable: true, width: 2305, height: 2881, observedAt: at, receivedAt: at },
});
const risk = (): AIRiskAnalysis => ({ level: '낮음', score: 0, coverage: 80, reason: 'unit test', actions: ['현장 통제를 먼저 확인하세요.'], factors: ['rain', 'forecast', 'river', 'traffic'].map(id => ({ id, label: id, value: 'unit test', score: id === 'river' ? null : 0, available: id !== 'river', weight: .25, detail: 'unit test' })) });

test('dashboard low risk keeps water qualification beside stage and action, without mutating risk', () => {
  const value = risk(), before = JSON.stringify(value);
  const html = renderToStaticMarkup(React.createElement(DashboardRiskSummary, { risk: value, disclosure: homeDisclosure({ risk: value, snapshot: snapshot(), now }), onInspect: noop }));
  assert.match(html, />낮음</); assert.match(html, /수위 기준·유역 미확인/); assert.match(html, /지금 확인할 일/); assert.match(html, /안전을 보장하지/); assert.match(html, /침수확률·공식 경보가 아닙니다/);
  assert.equal(JSON.stringify(value), before);
});
test('dashboard missing risk score remains unknown, not zero', () => {
  const value = risk(); value.score = null; value.level = '판단 보류';
  const html = renderToStaticMarkup(React.createElement(DashboardRiskSummary, { risk: value, disclosure: homeDisclosure({ risk: value, snapshot: null, loading: true, now }), onInspect: noop }));
  assert.match(html, />판단 보류</); assert.match(html, /기관 자료 조회 중/); assert.match(html, /<b>—<\/b>/); assert.doesNotMatch(html, /<b>0<\/b>/);
});
test('dashboard severe stage and action remain explicit even with incomplete data', () => {
  const value = risk(); value.level = '위험'; value.score = 90; value.actions = ['침수·통제 구간에 진입하지 마세요.'];
  const html = renderToStaticMarkup(React.createElement(DashboardRiskSummary, { risk: value, disclosure: homeDisclosure({ risk: value, snapshot: snapshot(), now }), onInspect: noop }));
  assert.match(html, /data-level="위험"/); assert.match(html, /침수·통제 구간에 진입하지 마세요/); assert.match(html, /유역 미확인/);
});
test('dashboard initial source strip shows waiting, not false receipt', () => {
  const html = renderToStaticMarkup(React.createElement(DashboardSources, { feeds: dataReception(null, now), synthetic: false, onOpen: noop }));
  assert.equal((html.match(/응답 대기/g) ?? []).length, 5); assert.doesNotMatch(html, /class="desk-source received"/);
});
test('dashboard source strip uses source timestamp instead of snapshot timestamp', () => {
  const data = snapshot(); data.traffic!.fetchedAt = new Date(now - 11 * 60000).toISOString();
  const html = renderToStaticMarkup(React.createElement(DashboardSources, { feeds: dataReception(data, now), synthetic: false, onOpen: noop }));
  assert.match(html, /desk-source stale/); assert.match(html, /지연·시각 미확인/); assert.match(html, /01:49|오후 01:49/);
});
test('dashboard synthetic source strip cannot present live receipt as scenario evidence', () => {
  const html = renderToStaticMarkup(React.createElement(DashboardSources, { feeds: dataReception(snapshot(), now), synthetic: true, onOpen: noop }));
  assert.match(html, /합성 시연 데이터/); assert.match(html, /혼합하지 않습니다/); assert.doesNotMatch(html, /desk-source received/);
});
test('dashboard metric preserves observed zero and source provenance', () => {
  const html = renderToStaticMarkup(React.createElement(DashboardMetric, { icon: null, label: '강수', value: '0', unit: 'mm/h', detail: '관측값', note: '기상청', at }));
  assert.match(html, />0<small>mm\/h/); assert.match(html, /기상청/); assert.doesNotMatch(html, /시각 미확인/);
});
test('dashboard unknown metric cannot fabricate an observation time', () => {
  const html = renderToStaticMarkup(React.createElement(DashboardMetric, { icon: null, label: '수위', value: '—', unit: 'm', detail: '미확인', note: '지역 위험점수 반영 제외' }));
  assert.match(html, />—<small>m/); assert.match(html, /시각 미확인/); assert.match(html, /위험점수 반영 제외/);
});
