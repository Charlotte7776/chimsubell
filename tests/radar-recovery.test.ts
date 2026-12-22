import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DiagnosticClient, ProviderFailure, type ProviderDiagnostic } from '../src/server/providerDiagnostics';
import { WeatherFeeds } from '../src/server/weatherFeeds';
import { RadarFeed, RADAR_RECOVERY_POLICY } from '../src/server/radarFeed';
import { DailyBudget, upstreamDailyLimits } from '../src/server/limits';
import { usableRadar } from '../src/domain/radar';
import { emptySnapshot, applyLiveUpdate } from '../src/domain/liveReception';
import { dataReception, feedStateLabel } from '../src/domain/dataReception';
import { DataReceptionView, receiptTime } from '../src/components/DataReceptionCard';
import { DashboardSources } from '../src/components/DashboardCards';

const initial = Date.parse('2026-10-18T00:48:29Z');
const privateMarker = 'ISOLATED-RADAR-TEST-KEY-DO-NOT-LOG';
const grid = () => new Uint8Array([2,0,2,0,0,0,0,0,0,0,0,0]);
type Action = { status?: number; ms?: number; empty?: boolean; transport?: string };
function fixture(actions: Action[], reserve?: () => Promise<void>) {
  let now = initial, calls = 0, reservations = 0;
  const diagnostics: ProviderDiagnostic[] = [], timeouts: number[] = [], delays: number[] = [];
  const client = new DiagnosticClient(async () => { reservations++; await reserve?.(); }, d => { diagnostics.push(d); }, async () => {
    const action = actions[calls++]; assert.ok(action, 'Unexpected upstream request'); now += action.ms ?? 0;
    if (action.transport) throw Object.assign(new Error(privateMarker), { cause: { code: action.transport } });
    return new Response(action.empty ? new Uint8Array() : grid(), { status: action.status ?? 200, headers: { 'content-type': 'application/octet-stream' } });
  }, () => now);
  const feeds = new WeatherFeeds(client, { radarKey: () => privateMarker, weatherKey: () => '', grid: () => ({ nx: 1, ny: 1 }),
    base: () => ({ baseDate: '', baseTime: '' }), clock: () => now });
  const feed = new RadarFeed(timeout => { timeouts.push(timeout); return feeds.radar(timeout); },
    { clock: () => now, sleep: async ms => { delays.push(ms); now += ms; } });
  return { feed, feeds, client, diagnostics, timeouts, delays, now: () => now, set: (value: number) => { now = value; }, counts: () => ({ calls, reservations }) };
}
const snapshot = (radar: Awaited<ReturnType<RadarFeed['read']>>) => ({ ...emptySnapshot({ lat: 34.88, lng: 128.62, address: 'isolated fixture' }), radar });

test('radar recovery: 504 retries once after backoff within the shared request window and preserves both diagnostics', async () => {
  const f = fixture([{ status: 504, ms: 30000 }, { ms: 6000 }]);
  const result = await f.feed.read();
  assert.deepEqual(f.counts(), { calls: 2, reservations: 2 }); assert.deepEqual(f.delays, [1000]);
  assert.deepEqual(f.timeouts, [40000, 11000]); assert.ok(f.now() - initial < RADAR_RECOVERY_POLICY.totalRequestWindowMs);
  assert.equal(result.dataAvailable, true); assert.equal(result.retryCount, 1); assert.equal(result.latestAttemptOk, true);
  assert.deepEqual(result.diagnostics?.map(d => d.code), ['ok']);
  assert.deepEqual(result.refreshAttempts?.map(d => d.httpStatus), [504, 200]);
  assert.equal(new Set(result.refreshAttempts?.map(d => d.requestId)).size, 2);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(privateMarker));
});

test('radar recovery: a second504 stops and the shared failure cooldown prevents a request storm', async () => {
  const f = fixture([{ status: 504, ms: 30000 }, { status: 504, ms: 1000 }]);
  const failed = await f.feed.read(); assert.equal(failed.ok, false); assert.equal(failed.dataAvailable, false);
  assert.equal(failed.retryCount, 1); assert.equal(failed.refreshAttempts?.length, 2);
  for (let i = 0; i < 20; i++) assert.deepEqual(await f.feed.read(), failed);
  assert.deepEqual(f.counts(), { calls: 2, reservations: 2 });
});

for (const status of [401, 403, 429, 500, 503]) test(`radar recovery: HTTP${status} has no automatic retry`, async () => {
  const f = fixture([{ status }]); const result = await f.feed.read();
  assert.deepEqual(f.counts(), { calls: 1, reservations: 1 }); assert.deepEqual(f.delays, []);
  assert.equal(result.retryCount, 0); assert.equal(result.diagnostics?.[0].httpStatus, status);
});

for (const transport of ['ECONNRESET', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED']) test(`radar recovery: ${transport} has no automatic retry`, async () => {
  const f = fixture([{ transport }]); await f.feed.read();
  assert.deepEqual(f.counts(), { calls: 1, reservations: 1 }); assert.deepEqual(f.delays, []);
});

test('radar recovery: initial budget rejection starts no network request and no retry', async () => {
  const f = fixture([], async () => { throw new Error('시연 서버의 제공기관 일일 호출 제한에 도달했습니다. 새 자료 수신이 보류됩니다.'); });
  const result = await f.feed.read(); assert.deepEqual(f.counts(), { calls: 0, reservations: 1 });
  assert.equal(result.diagnostics?.[0].code, 'daily_limit'); assert.equal(result.retryCount, 0);
});

test('radar recovery: retry consumes its own persisted daily budget and cannot exceed the cap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rainpath-radar-budget-'));
  try {
    const file = join(dir, 'budget.json'), budget = new DailyBudget(file, { ...upstreamDailyLimits, radar: 1 }, () => initial);
    const f = fixture([{ status: 504 }], () => budget.reserve('radar'));
    const result = await f.feed.read(); assert.equal(result.ok, false); assert.equal(result.diagnostics?.[0].code, 'daily_limit');
    assert.deepEqual(f.counts(), { calls: 1, reservations: 2 });
    assert.equal(JSON.parse(await readFile(file, 'utf8')).counts.radar, 1);
    await f.feed.read(); assert.deepEqual(f.counts(), { calls: 1, reservations: 2 });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('radar recovery: simultaneous app/web readers share exactly one retry sequence', async () => {
  const f = fixture([{ status: 504 }, {}]);
  const results = await Promise.all(Array.from({ length: 12 }, () => f.feed.read()));
  assert.ok(results.every(r => r.ok && r.dataAvailable)); assert.deepEqual(f.counts(), { calls: 2, reservations: 2 });
});

test('radar recovery: a failed refresh retains only still-valid original receipt/product times', async () => {
  const f = fixture([{}, { status: 504, ms: 30000 }, { status: 504 }]);
  const first = await f.feed.read(); f.set(initial + 10 * 60000);
  const retained = await f.feed.read(); assert.equal(retained.ok, true); assert.equal(retained.dataAvailable, true);
  assert.equal(retained.usingLastValid, true); assert.equal(retained.latestAttemptOk, false);
  assert.equal(retained.observedAt, first.observedAt); assert.equal(retained.receivedAt, first.receivedAt);
  assert.notEqual(retained.lastAttemptAt, first.lastAttemptAt); assert.equal(retained.diagnostics?.[0].httpStatus, 504);
  assert.equal(usableRadar(retained, f.now()), true); assert.deepEqual(f.counts(), { calls: 3, reservations: 3 });
});

test('radar recovery: an empty200 product keeps a prior valid record without retry or invented zero', async () => {
  const f = fixture([{}, { empty: true }]); const first = await f.feed.read(); f.set(initial + 10 * 60000);
  const result = await f.feed.read(); assert.equal(result.usingLastValid, true); assert.equal(result.observedAt, first.observedAt);
  assert.equal(result.diagnostics?.[0].code, 'no_grid'); assert.equal(result.retryCount, 0);
  assert.equal(Object.hasOwn(result, 'rainfall'), false); assert.deepEqual(f.counts(), { calls: 2, reservations: 2 });
});

test('radar recovery: a last-valid record expires during the failure cooldown without a new request', async () => {
  const f = fixture([{}, { status: 503 }]); const first = await f.feed.read();
  const expiry = Date.parse(first.observedAt!) + 60 * 60000;
  f.set(expiry - 60000); assert.equal((await f.feed.read()).usingLastValid, true);
  f.set(expiry + 1); const expired = await f.feed.read();
  assert.equal(expired.ok, false); assert.equal(expired.dataAvailable, false); assert.equal(expired.observedAt, undefined);
  assert.equal(expired.receivedAt, undefined); assert.deepEqual(f.counts(), { calls: 2, reservations: 2 });
});

test('radar recovery: clock rollback cannot extend or serve a future received record', async () => {
  const f = fixture([{}, { status: 503 }]); await f.feed.read(); f.set(initial - 1000);
  const result = await f.feed.read(); assert.equal(result.ok, false); assert.equal(result.usingLastValid, false);
  assert.equal(result.observedAt, undefined); assert.deepEqual(f.counts(), { calls: 2, reservations: 2 });
});

test('radar recovery: process restart has no synthetic last-valid record', async () => {
  const f = fixture([{}]); await f.feed.read();
  const fresh = fixture([{ status: 503 }]); const result = await fresh.feed.read();
  assert.equal(result.ok, false); assert.equal(result.observedAt, undefined); assert.equal(result.usingLastValid, false);
});

test('radar recovery: a new successful refresh replaces fallback and failure diagnostics', async () => {
  const f = fixture([{}, { status: 503 }, {}]); const first = await f.feed.read();
  f.set(initial + 10 * 60000); assert.equal((await f.feed.read()).usingLastValid, true);
  f.set(initial + 12 * 60000); const recovered = await f.feed.read();
  assert.equal(recovered.usingLastValid, false); assert.equal(recovered.latestAttemptOk, true);
  assert.notEqual(recovered.observedAt, first.observedAt); assert.deepEqual(recovered.diagnostics?.map(d => d.code), ['ok']);
});

test('radar recovery: insufficient time remaining skips the retry', async () => {
  const f = fixture([{ status: 504, ms: 41001 }]); const result = await f.feed.read();
  assert.equal(result.ok, false); assert.equal(result.retryCount, 0); assert.deepEqual(f.delays, []);
  assert.deepEqual(f.counts(), { calls: 1, reservations: 1 });
});

test('radar recovery: event-loop delay cannot start a retry after its window', async () => {
  const f = fixture([{ status: 504, ms: 30000 }]);
  const feed = new RadarFeed(timeout => f.feeds.radar(timeout), { clock: f.now, sleep: async () => { f.set(initial + 42001); } });
  assert.equal((await feed.read()).retryCount, 0); assert.deepEqual(f.counts(), { calls: 1, reservations: 1 });
});

test('radar recovery: app and dashboard label retained data distinctly and never count it as a new receipt', async () => {
  const f = fixture([{}, { status: 503 }]); const first = await f.feed.read(); f.set(initial + 10 * 60000);
  const value = await f.feed.read(), data = snapshot(value), feeds = dataReception(data, f.now());
  const radar = feeds.find(item => item.id === 'radar')!;
  assert.equal(radar.state, 'retained'); assert.equal(feedStateLabel(radar), '이전 정상자료');
  assert.equal(radar.at, first.observedAt); assert.match(radar.detail, /최근 갱신 실패/);
  const app = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds, coverage: 0, expanded: true }));
  const dashboard = renderToStaticMarkup(React.createElement(DashboardSources, { feeds, synthetic: false, onOpen: () => {} }));
  assert.match(app, /0\/5 수신/); assert.match(app, /reception-item retained/); assert.match(app, /이전 정상자료/);
  assert.match(dashboard, /desk-source retained/); assert.match(dashboard, /이전 정상자료/);
  assert.ok(app.includes(receiptTime(first.observedAt))); assert.ok(dashboard.includes(receiptTime(first.observedAt)));
  assert.equal(dataReception(data, f.now(), true).find(i => i.id === 'radar')!.state, 'stale');
  assert.equal(dataReception(data, Date.parse(first.observedAt!) + 60 * 60000 + 1).find(i => i.id === 'radar')!.state, 'stale');
  const at = new Date(f.now()).toISOString();
  const before = applyLiveUpdate(snapshot(first), { type: 'source', source: 'weather', at,
    data: { ok: true, observedAt: at, currentRainfall: 60, expectedRainfall1h: null } });
  const after = applyLiveUpdate(before, { type: 'source', source: 'radar', at, data: value });
  assert.deepEqual(after.risk, before.risk);
});

test('radar recovery: callers cannot mutate the retained cache to reset its receipt time', async () => {
  const f = fixture([{}]); const first = await f.feed.read(), original = first.receivedAt;
  first.receivedAt = new Date(initial + 60000).toISOString(); first.observedAt = first.receivedAt;
  const cached = await f.feed.read(); assert.equal(cached.receivedAt, original); assert.equal(f.counts().calls, 1);
});
