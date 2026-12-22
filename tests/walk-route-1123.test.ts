import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWalkRoute, samplePath, type WalkRoute } from '../src/domain/walkRouteCheck';
import { parseTmapPedestrian } from '../src/server/walkRoute';
import type { RiskZone } from '../src/types';

const A = { lat: 34.8806, lng: 128.6211 }, B = { lat: 34.8806, lng: 128.6241 }, C = { lat: 34.8836, lng: 128.6241 };
const route = (extra: Partial<WalkRoute> = {}): WalkRoute => ({ legs: [{ name: '고현로', distanceM: 274, path: [A, B] }, { name: '중앙로', distanceM: 333, path: [B, C] }], turns: [], totalDistanceM: 607, totalTimeS: 520, ...extra });
const zone = (lat: number, lng: number): RiskZone => ({ id: 'z1', name: '고현천 하상도로', type: '통제', lat, lng, radius: 30 } as RiskZone);

test('TMAP GeoJSON을 구간·안내점으로 바꾼다', () => {
  const r = parseTmapPedestrian({ features: [
    { geometry: { type: 'Point', coordinates: [128.6211, 34.8806] }, properties: { pointType: 'SP', totalDistance: 1084, totalTime: 928, turnType: 200 } },
    { geometry: { type: 'LineString', coordinates: [[128.6211, 34.8806], [128.6241, 34.8806]] }, properties: { name: '고현로', distance: 274, facilityType: '14' } },
    { geometry: { type: 'LineString', coordinates: [[1, 2]] }, properties: {} },
  ] });
  assert.equal(r.totalDistanceM, 1084); assert.equal(r.legs.length, 1); assert.equal(r.legs[0].facilityType, 14); assert.equal(r.turns[0].turnType, 200);
});

test('겹치는 위험이 없으면 "안전"이 아니라 "받은 정보 범위"로 말한다', () => {
  const c = checkWalkRoute(route(), { hazards: [], severeRain: false, hazardsFresh: true, flood: () => ({ inZone: false }) });
  assert.equal(c.status, 'checked'); assert.match(c.title, /받은 정보 범위/); assert.doesNotMatch(c.title, /안전/); assert.equal(c.minutes, 9);
});

const noFlood = () => ({ inZone: false });
test('침수 예상 구역 자료가 없으면 "위험 없음"이 아니라 확인 보류', () => {
  const c = checkWalkRoute(route(), { hazards: [], severeRain: false, hazardsFresh: true });
  assert.equal(c.status, 'unverified'); assert.match(c.title, /침수 예상 구역 자료/);
});

test('통제 구간과 겹치면 피하라고 한다', () => {
  const c = checkWalkRoute(route(), { hazards: [zone(34.8806, 128.6226)], severeRain: false, hazardsFresh: true, flood: noFlood });
  assert.equal(c.status, 'blocked'); assert.match(c.findings[0].text, /고현천 하상도로/);
});

test('침수 예상 구역 통과 길이를 잰다', () => {
  const c = checkWalkRoute(route(), { hazards: [], severeRain: false, hazardsFresh: true, flood: (_lat, lng) => (lng < 128.6241 ? { inZone: true, depthLabel: '0.5~1m', minDepthM: 0.5 } : { inZone: false }) });
  assert.equal(c.status, 'caution'); assert.ok(c.floodZoneM > 200 && c.floodZoneM < 300, String(c.floodZoneM)); assert.match(c.findings.find(f => f.kind === 'flood-zone')!.text, /0\.5~1m/);
});

test('지하보도는 강한 비에서 차단, 평소엔 주의. 계단은 안내', () => {
  const r = route({ legs: [{ name: '지하보도', distanceM: 40, facilityType: 14, path: [A, B] }], turns: [{ turnType: 127, at: B, description: '계단' }] });
  assert.equal(checkWalkRoute(r, { hazards: [], severeRain: true, hazardsFresh: true, flood: noFlood }).status, 'blocked');
  const calm = checkWalkRoute(r, { hazards: [], severeRain: false, hazardsFresh: true, flood: noFlood });
  assert.equal(calm.status, 'caution'); assert.ok(calm.findings.some(f => f.kind === 'stairs' && f.level === 'info'));
});

test('통제 자료가 오래되면 확인 보류', () => {
  const c = checkWalkRoute(route(), { hazards: [], severeRain: false, hazardsFresh: false, flood: noFlood });
  assert.equal(c.status, 'unverified'); assert.match(c.title, /통제 자료/);
});

test('경로 표본점은 간격 이하로 촘촘하다', () => {
  const pts = samplePath([A, B], 25);
  assert.ok(pts.length >= 12); assert.deepEqual(pts.at(-1), B);
});
