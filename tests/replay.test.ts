import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { intersectsHazard } from '../src/domain/routing';
import { frameAt, evaluateFrame, evaluateLabels, eventLeadTime, synthetic2019, trainingRoute, assertEventDisjoint, observationAsOf } from '../src/domain/replay';
import type { ReplayBundle, ValidationRow } from '../src/domain/replay';
const bundle: ReplayBundle = JSON.parse(fs.readFileSync(new URL('../public/data/geoje-replay.v1.json', import.meta.url), 'utf8'));
const observed = bundle.events[0], training = synthetic2019();
test('observed replay has 721 valid water values and 577 preserved nulls', () => {
  assert.equal(observed.frames.length, 721); assert.equal(observed.frames.filter(f => f.waterLevel !== null).length, 721);
  assert.equal(bundle.events[1].frames.length, 577); assert.ok(bundle.events[1].frames.every(f => f.waterLevel === null));
});
test('historical hourly rain forecast and closure are not fabricated', () => {
  assert.ok(bundle.events.every(e => e.frames.every(f => f.rainfall1h === null && f.forecast1h === null && f.blocked === null)));
});
test('historical frames have exact unique ten-minute intervals', () => {
  for (const e of bundle.events) { assert.equal(new Set(e.frames.map(f => f.at)).size, e.frames.length); for (let i = 1; i < e.frames.length; i++) assert.equal(Date.parse(e.frames[i].at) - Date.parse(e.frames[i - 1].at), 600000); }
});
test('real peak and guarded strict-mode results are reproduced', () => {
  const peak = observed.frames.find(f => f.waterLevel === 3.87)!; assert.equal(peak.at, '2026-08-17T03:40:00+09:00');
  assert.ok(observed.frames.every(f => evaluateFrame(observed, f, bundle.thresholds).score === null));
  const assumed = evaluateFrame(observed, peak, bundle.thresholds, true); assert.equal(assumed.level, '위험'); assert.equal(assumed.coverage, 20); assert.equal(assumed.officialWarning, null);
});
test('unknown rainfall accumulation cannot alter historical risk', () => {
  const f = observed.frames[0]; assert.deepEqual(evaluateFrame(observed, { ...f, gucheonMm: 999, yeonchoMm: 999 }, bundle.thresholds), evaluateFrame(observed, f, bundle.thresholds));
});
test('frame selector does not read future data and expires stale slots', () => {
  const at = Date.parse(observed.frames[0].at); assert.equal(frameAt(observed, at - 1), null); assert.equal(frameAt(observed, at + 599999)?.at, observed.frames[0].at);
  assert.equal(frameAt({ ...observed, frames: [observed.frames[0]] }, at + 600000), null);
});
test('latest missing measurement is not replaced with old value', () => {
  const f = observed.frames[0], next = { ...observed.frames[1], waterLevel: null };
  assert.equal(frameAt({ ...observed, frames: [f, next] }, Date.parse(next.at))?.waterLevel, null);
});
test('2019 is synthetic and shared risk engine handles escalation and gaps', () => {
  assert.equal(training.kind, 'synthetic'); assert.ok(training.frames.every(f => f.at.startsWith('2019')));
  assert.equal(evaluateFrame(training, training.frames[0], bundle.thresholds).level, '낮음');
  assert.equal(evaluateFrame(training, training.frames[15], bundle.thresholds).level, '위험');
  assert.equal(evaluateFrame(training, training.frames[31], bundle.thresholds).level, '판단 보류');
});
test('synthetic detour reacts to replay clock closure and feed outage', () => {
  assert.equal(trainingRoute(training.frames[0]).selectedId, 'training-direct');
  assert.equal(trainingRoute(training.frames[18]).selectedId, 'training-detour');
  assert.equal(trainingRoute(training.frames[31]).status, 'unverified'); assert.deepEqual(trainingRoute(training.frames[31]).path, []);
});
test('no verified labels yields no accuracy estimates', () => { const r = evaluateLabels([]); assert.equal(r.recall, null); assert.equal(r.precision, null); assert.equal(r.falsePositiveRate, null); });
test('verified negatives and abstentions remain distinct', () => {
  const base = { eventId: 'a', areaId: 'road-1', at: observed.frames[0].at, verified: true, source: 'confirmed-case' };
  const rows: ValidationRow[] = [{ ...base, score: 80, truth: true }, { ...base, score: 10, truth: true }, { ...base, score: 90, truth: false }, { ...base, score: 0, truth: false }, { ...base, score: null, truth: true }, { ...base, score: 100, truth: false, verified: false }];
  const result = evaluateLabels(rows.map((r, i) => ({ ...r, areaId: `road-${i}` }))); assert.equal(result.labeled, 5); assert.equal(result.recall, .5); assert.equal(result.falsePositiveRate, .5); assert.equal(result.predictionCoverage, .8); assert.equal(result.abstainedPositive, 1);
});
test('duplicate space-time labels cannot inflate evaluation counts', () => {
  const row: ValidationRow = { eventId: 'a', areaId: 'r', at: observed.frames[0].at, score: 80, truth: true, verified: true, source: 'official' };
  assert.throws(() => evaluateLabels([row, row]));
});
test('lead time requires verified onset in same event and area', () => {
  const incident = { eventId: 'a', areaId: 'r', onsetAt: '2019-07-01T12:00:00+09:00', verified: true, source: 'verified onset', lookbackMinutes: 60 };
  const rows: ValidationRow[] = [{ eventId: 'a', areaId: 'r', at: '2019-07-01T11:30:00+09:00', score: 80, truth: null, verified: false }];
  assert.equal(eventLeadTime(rows, incident), 30); assert.equal(eventLeadTime(rows, { ...incident, verified: false }), null); assert.equal(eventLeadTime(rows, { ...incident, areaId: 'other' }), null);
});
test('event split leakage is rejected', () => { assert.throws(() => assertEventDisjoint(['2026-geoje'], ['2026-geoje'])); assert.doesNotThrow(() => assertEventDisjoint(['2024-geoje'], ['2026-geoje'])); });
test('observations released later cannot leak into earlier decisions', () => {
  const now = Date.parse('2019-07-01T10:00:00+09:00');
  const late = { observedAt: '2019-07-01T09:50:00+09:00', availableAt: '2019-07-01T10:05:00+09:00', value: 80 };
  assert.equal(observationAsOf([late], now, 60), null); assert.equal(observationAsOf([late], now + 300000, 60)?.value, 80);
});
test('facility review preserves counts and position mismatch', () => {
  assert.equal(bundle.facilities.filter(f => f.kind === 'shelter').length, 21); assert.equal(bundle.facilities.filter(f => f.kind === 'underpass').length, 5);
  assert.equal(bundle.facilities.find(f => f.name === '장평지하차도')?.flagged, true);
});
test('polygon boundary touching excluded with zero buffer', () => {
  const zone = { id: 'p', name: 'polygon', lat: 35, lng: 128, type: '침수' as const, radius: 0, description: 'test', geometryKind: 'polygon' as const, geometry: [{ lat: 35, lng: 128 }, { lat: 35.001, lng: 128 }, { lat: 35.001, lng: 128.001 }, { lat: 35, lng: 128.001 }] };
  assert.equal(intersectsHazard([{ lat: 35, lng: 127.999 }, { lat: 35, lng: 128.002 }], zone, 0), true);
});
