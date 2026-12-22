import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standardWatershedMatch } from '../src/server/standardWatersheds';
import { assessRisk } from '../src/domain/risk';
import { verifiedRiverBasins } from '../src/server/riverBasins';
import type { LiveRiver, LiveTraffic, LiveWeather } from '../src/types';

const now = Date.parse('2026-08-17T01:00:00+09:00');
const iso = new Date(now - 5 * 60000).toISOString();
const gohyeon = { lat: 34.8806, lng: 128.6211 };
const dokbong = { stationCode: '2503635', coordinates: { lat: 34.87722, lng: 128.63333 }, distanceKm: 1.2 };
const weather: LiveWeather = { ok: true, observedAt: iso, currentRainfall: 5, forecastAt: new Date(now + 3000000).toISOString(), expectedRainfall1h: 3 };
const traffic: LiveTraffic = { ok: true, fetchedAt: new Date(now - 60000).toISOString(), items: [] };
const river = (status: LiveRiver['status'], extra: Partial<LiveRiver> = {}): LiveRiver => ({ ok: true, observedAt: iso, waterLevel: 3.2, status, thresholdAvailable: true, basinMatched: false, distanceKm: 1.2, stationName: '독봉교', standardWatershed: standardWatershedMatch(gohyeon, dokbong), ...extra });

test('Gohyeon and Dokbong are inside WAMIS standard watershed 250302; far or other stations are not', () => {
  const m = standardWatershedMatch(gohyeon, dokbong);
  assert.equal(m?.basinId, '250302');
  assert.equal(standardWatershedMatch({ lat: 34.893, lng: 128.69 }, dokbong), undefined); // 옥포(다른 유역)
  assert.equal(standardWatershedMatch(gohyeon, { ...dokbong, distanceKm: 6 }), undefined);
  assert.equal(standardWatershedMatch(gohyeon, { ...dokbong, stationCode: '9999999' }), undefined);
  assert.equal(verifiedRiverBasins.length, 0); // 관측소 전용 유역 목록은 그대로 비어 있다
});

test('raise-only: 심각 → at least 위험, 경계 → at least 경계', () => {
  assert.equal(assessRisk({ weather, river: river('위험'), traffic }, now).level, '위험');
  assert.equal(assessRisk({ weather, river: river('경계'), traffic }, now).level, '경계');
});

test('raise-only never lowers: calm river leaves the rain-based result unchanged', () => {
  const heavy = { ...weather, currentRainfall: 75 };
  const without = assessRisk({ weather: heavy, river: { ok: false }, traffic }, now);
  const withSafe = assessRisk({ weather: heavy, river: river('안전'), traffic }, now);
  assert.equal(withSafe.level, without.level); assert.equal(withSafe.score, without.score); assert.equal(withSafe.coverage, without.coverage);
});

test('no standard watershed match keeps the river out of the score as before', () => {
  const r = assessRisk({ weather, river: river('위험', { standardWatershed: undefined }), traffic }, now);
  assert.notEqual(r.level, '위험');
  assert.match(r.factors.find(f => f.id === 'river')!.value, /점수 제외/);
});

test('raise-only factor is labelled as standard watershed reference', () => {
  const f = assessRisk({ weather, river: river('위험'), traffic }, now).factors.find(x => x.id === 'river')!;
  assert.match(f.value, /심각 · 표준유역 참고/); assert.equal(f.available, false); assert.match(f.detail, /250302/);
});
