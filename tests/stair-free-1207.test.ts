// 12-07 계단 없는 길(휠체어·유모차). 좌표·도로는 모두 시험용 합성 자료.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWalkRoute, type WalkRoute } from '../src/domain/walkRouteCheck';
import { tmapSearchOption } from '../src/server/walkRoute';

const A = { lat: 35, lng: 128 }, B = { lat: 35, lng: 128.001 }, C = { lat: 35, lng: 128.002 };
const ctx = { hazards: [], severeRain: false, hazardsFresh: true, rainKnown: true, flood: () => ({ inZone: false }) };
const route = (opts: { stairLeg?: boolean; stairTurn?: boolean }): WalkRoute => ({
  legs: [
    { name: '시험로', distanceM: 90, facilityType: 11, path: [A, B] },
    { name: '시험 계단', distanceM: 90, facilityType: opts.stairLeg ? 17 : 11, path: [B, C] },
  ],
  turns: opts.stairTurn ? [{ turnType: 127, at: B, description: '계단 진입' }] : [],
  totalDistanceM: 180, totalTimeS: 180,
});

test('TMAP 옵션: 계단 없는 길이면 30, 아니면 0(추천)', () => {
  assert.equal(tmapSearchOption(true), '30');
  assert.equal(tmapSearchOption(false), '0');
});

test('안내 지점 없이 구간(facilityType 17)으로만 온 계단도 찾는다', () => {
  const r = checkWalkRoute(route({ stairLeg: true }), ctx);
  const s = r.findings.filter(f => f.kind === 'stairs');
  assert.equal(s.length, 1);
  assert.equal(s[0].level, 'info');
  assert.match(s[0].text, /시험 계단/);
});

test('같은 계단을 안내 지점과 구간으로 두 번 주면 한 번만 적는다', () => {
  const r = checkWalkRoute(route({ stairLeg: true, stairTurn: true }), ctx);
  assert.equal(r.findings.filter(f => f.kind === 'stairs').length, 1);
});

test('계단 없는 길을 요청했는데 계단이 남으면 주의로 올리고 한계 문구를 붙인다', () => {
  const r = checkWalkRoute(route({ stairLeg: true }), { ...ctx, stairFree: true });
  const s = r.findings.find(f => f.kind === 'stairs');
  assert.equal(s?.level, 'caution');
  assert.equal(r.status, 'caution');
  assert.ok(r.limits.some(l => /계단 제외/.test(l)));
});

test('계단 없는 길로 받았고 계단도 없으면 그대로 통과', () => {
  const r = checkWalkRoute(route({}), { ...ctx, stairFree: true });
  assert.equal(r.status, 'checked');
  assert.equal(r.findings.length, 0);
});
