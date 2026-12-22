import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clusterSignals } from '../src/domain/signalClusters';
import { geojeDemoSignals } from '../src/control/geojeClusterDemo';
import { sanitizeClusterSummaries, clusterPrompt, summarizeClusters } from '../src/server/clusterSummary';
import { confirmedZoneFrom, readConfirmedZones, saveConfirmedZone, CONFIRMED_ZONES_KEY } from '../src/domain/confirmedZones';

const now = Date.parse('2026-11-19T09:00:00Z');

test('Geoje demo forms three clusters (고현천 first, with an official alert); the lone report is left out', () => {
  const c = clusterSignals(geojeDemoSignals(now), now);
  assert.equal(c.length, 3);
  assert.equal(c[0].place, '고현천 하상도로'); assert.equal(c[0].reports, 4); assert.equal(c[0].alerts, 1);
  assert.ok(c.every(x => !x.signals.some(s => s.id === 'demo-r9')));
});

test('AI output is sanitized: unknown ids fall back to rule summaries, merged groups keep report numbers only', () => {
  const c = clusterSignals(geojeDemoSignals(now), now);
  const out = sanitizeClusterSummaries(c, { clusters: [{ id: 'c0', summary: '고현천 하상도로 주변 · 도로 침수 제보 4건 + 통제 문자 1건 · 30분 사이', merged: [[1, 2], [3, 4], [1, 99]] }] }); // 3번은 재난문자라 합치기 대상 아님
  assert.equal(out[0].source, 'ai'); assert.deepEqual(out[0].merged, [[1, 2]]);
  assert.equal(out[1].source, 'rule'); assert.equal(out[1].summary, c[1].summary);
  assert.doesNotMatch(clusterPrompt(c), /34\.88|128\.6/); // 좌표는 보내지 않는다
});

test('without an API key, summaries are rule-based', async () => {
  const saved = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { const c = clusterSignals(geojeDemoSignals(now), now); const s = await summarizeClusters(c); assert.ok(s.every(x => x.source === 'rule')); }
  finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});

test('confirmed cluster becomes a citizen-map zone "확인된 위험 구간" and expires', () => {
  const mem = new Map<string, string>(); const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const c = clusterSignals(geojeDemoSignals(now), now)[0];
  saveConfirmedZone(storage, confirmedZoneFrom(c, c.summary, now), now);
  const z = readConfirmedZones(storage, now);
  assert.equal(z.length, 1); assert.equal(z[0].name, '확인된 위험 구간'); assert.match(z[0].source ?? '', /시연/);
  assert.equal(readConfirmedZones(storage, now + 7 * 3600000).length, 0);
  assert.ok(mem.has(CONFIRMED_ZONES_KEY));
  assert.equal(z[0].description, '고현천 하상도로 주변 · 제보 4건'); // 시민 카드는 짧게
});

test('AI time ranges like "+0분~+30분" become "30분 사이"', () => {
  const c = clusterSignals(geojeDemoSignals(now), now);
  const out = sanitizeClusterSummaries(c, { clusters: [{ id: 'c0', summary: '고현천 하상도로 주변 · 침수 제보 4건(+문자 1건) · +0분~+30분', merged: [] }] });
  assert.equal(out[0].summary, '고현천 하상도로 주변 · 침수 제보 4건(+문자 1건) · 30분 사이');
});
