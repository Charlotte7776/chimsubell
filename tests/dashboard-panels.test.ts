import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FreshnessBar, WhyPanel, EventTimeline, LeadSparkline, LEAD_MARKS, leadMinutes, whyRows, inboxCounts } from '../src/components/DashboardPanels';
import type { AIRiskAnalysis } from '../src/types';
import type { FeedStatus } from '../src/domain/dataReception';
import type { CitizenReport } from '../src/domain/operations';

const now = Date.parse('2026-10-31T14:00:00Z');
const risk: AIRiskAnalysis = { level: '위험', score: 91, coverage: 100, reason: '', actions: ['침수·통제 구간에 들어가지 마세요.'], factors: [
  { id: 'rain', label: '강수', value: '59.2mm/h', score: 86, weight: .35, available: true, detail: '' },
  { id: 'forecast', label: '예보', value: '—', score: null, weight: .25, available: false, detail: '예보 미수신' },
  { id: 'river', label: '하천', value: '3.16m', score: 100, weight: .2, available: true, detail: '' },
  { id: 'traffic', label: '도로', value: '0건', score: 0, weight: .2, available: true, detail: '' },
] };
const feeds: FeedStatus[] = [
  { id: 'weather', label: '강수', state: 'received', at: new Date(now - 5 * 60000).toISOString(), detail: '' },
  { id: 'river', label: '하천', state: 'stale', at: new Date(now - 90 * 60000).toISOString(), detail: '' },
  { id: 'traffic', label: '도로', state: 'missing', detail: '' },
  { id: 'shelters', label: '시설', state: 'waiting', detail: '', pending: true },
  { id: 'radar', label: '레이더', state: 'received', at: new Date(now - 60000).toISOString(), detail: '' },
];

test('why panel: weighted sum uses only available factors and flags the floor', () => {
  const rows = whyRows(risk);
  assert.equal(Math.round(rows.weightSum * 100), 75);
  assert.equal(rows.weighted, Math.round((86 * .35 + 100 * .2 + 0 * .2) / .75)); // 67
  assert.equal(rows.floorApplied, true);
  const html = renderToStaticMarkup(React.createElement(WhyPanel, { risk, synthetic: false }));
  assert.match(html, /왜 위험인가/); assert.match(html, /최저점 적용/); assert.match(html, /미확인 · 제외/); assert.match(html, /85 위험/);
  const pending = renderToStaticMarkup(React.createElement(WhyPanel, { risk: { ...risk, level: '판단 보류', score: null }, synthetic: false }));
  assert.match(pending, /판단 보류 · /);
});
test('freshness bar: minutes-ago per source, never hides missing or waiting feeds', () => {
  const html = renderToStaticMarkup(React.createElement(FreshnessBar, { feeds, synthetic: false, now }));
  assert.match(html, /기상청[\s\S]*5분 전/); assert.match(html, /홍수통제소[\s\S]*90분 전/); assert.match(html, /UTIC 도로[\s\S]*시각 없음/); assert.match(html, /대기/); assert.match(html, /재난문자[\s\S]*미연계/);
});
test('timeline: newest first, citizen reports marked, next actions shown', () => {
  const html = renderToStaticMarkup(React.createElement(EventTimeline, { feeds, actions: risk.actions!, synthetic: false, now, hazards: [
    { id: 'citizen:1', type: '침수', name: '고현시장 앞 물 고임', lat: 34.88, lng: 128.62, description: '', observedAt: new Date(now - 10 * 60000).toISOString() },
  ] }));
  assert.match(html, /검토된 제보 · 고현시장 앞 물 고임/); assert.match(html, /침수·통제 구간에 들어가지 마세요/);
  assert.ok(html.indexOf('레이더 수신') < html.indexOf('기상청 수신'));
});
test('lead sparkline: 82 minutes between app verdict and official message; chart skips null levels', () => {
  assert.equal(leadMinutes(), 82);
  assert.equal(LEAD_MARKS[0].at < LEAD_MARKS[1].at, true);
  const frames = [
    { at: '2026-08-16T18:00:00+09:00', waterLevel: 2.0, gucheonMm: 0, yeonchoMm: 0, rainfall1h: null, forecast1h: null, blocked: null },
    { at: '2026-08-17T00:00:00+09:00', waterLevel: null, gucheonMm: 0, yeonchoMm: 0, rainfall1h: null, forecast1h: null, blocked: null },
    { at: '2026-08-17T01:00:00+09:00', waterLevel: 3.16, gucheonMm: 0, yeonchoMm: 0, rainfall1h: null, forecast1h: null, blocked: null },
    { at: '2026-08-17T06:00:00+09:00', waterLevel: 2.5, gucheonMm: 0, yeonchoMm: 0, rainfall1h: null, forecast1h: null, blocked: null },
  ];
  const html = renderToStaticMarkup(React.createElement(LeadSparkline, { frames }));
  assert.match(html, /<svg/); assert.equal((html.match(/M[\d.]+,[\d.]+/g) || []).length, 2);
  assert.match(renderToStaticMarkup(React.createElement(LeadSparkline, { frames: [] })), /불러오지 못했습니다/);
});
test('inbox counts separate pending, approved, rejected and expired', () => {
  const base = { type: '침수' as const, lat: 34.88, lng: 128.62, description: 'x', observedAt: new Date(now - 60000).toISOString(), receivedAt: new Date(now - 60000).toISOString(), history: [] };
  const live = new Date(now + 3600000).toISOString(), dead = new Date(now - 1000).toISOString();
  const reports: CitizenReport[] = [
    { ...base, id: 'a', state: 'pending', expiresAt: live }, { ...base, id: 'b', state: 'approved', expiresAt: live },
    { ...base, id: 'c', state: 'rejected', expiresAt: live }, { ...base, id: 'd', state: 'withdrawn', expiresAt: live }, { ...base, id: 'e', state: 'pending', expiresAt: dead },
  ];
  assert.deepEqual(inboxCounts(reports, now), { pending: 1, approved: 1, rejected: 2, expired: 1 });
});
