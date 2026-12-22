// 12-03 회피 경로(본선 심사 피드백). 좌표·도로·위험정보는 모두 시험용 합성 자료.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detourCandidates, findDetour, walkBlockers, walkScore, walkDetourInfo, routeBlockers, underpassBlockers, type Blocker } from '../src/domain/detour';
import { checkWalkRoute, type WalkRoute } from '../src/domain/walkRouteCheck';
import { tmapPassList } from '../src/server/walkRoute';
import { parseKakaoRoutes } from '../src/server/kakaoRoutes';
import { selectRoute, distanceMeters, type Point } from '../src/domain/routing';
import { kakaoNaviDestination, navigationHandoff } from '../src/domain/navigationHandoff';
import type { LiveRoute, RiskZone } from '../src/types';

const O = { lat: 35, lng: 128 }, D = { lat: 35, lng: 128.02 }, MID = { lat: 35, lng: 128.01 };
const zone: RiskZone = { id: 'z1', name: '합성 하상도로', type: '통제', lat: MID.lat, lng: MID.lng, radius: 100, description: '시험', approximate: true };
const blocker: Blocker = { at: MID, radiusM: 100, label: '합성 하상도로 통제' };

test('경유지 후보: 위험 지점을 진행 방향 양옆으로 밀어내고 짧은 우회부터 준다', () => {
  const c = detourCandidates(O, D, [blocker]);
  assert.equal(c.length, 6, '12-09: 150·350·600m × 양쪽');
  const first = c[0][0];
  assert.ok(Math.abs(distanceMeters(first, MID) - 280) < 5, '반경 100 + 완충 30 + 150m');
  assert.ok(Math.abs(first.lng - MID.lng) < 1e-6, '동서 방향 진행이면 남북으로만 민다');
  assert.ok(c[0][0].lat > 35 !== c[1][0].lat > 35, '첫 두 후보는 서로 반대쪽');
  assert.ok(distanceMeters(c[2][0], MID) > distanceMeters(c[0][0], MID));
});

test('경유지가 다른 위험 반경 안에 떨어지면 버린다', () => {
  const left = detourCandidates(O, D, [blocker])[0][0];
  const c = detourCandidates(O, D, [blocker, { at: left, radiusM: 100, label: '두 번째' }]);
  for (const via of c) for (const p of via) assert.ok(distanceMeters(p, left) > 130);
});

test('출발·도착이 너무 가깝거나 위험 지점이 없으면 후보가 없다', () => {
  assert.deepEqual(detourCandidates(O, { lat: 35, lng: 128.0002 }, [blocker]), []);
  assert.deepEqual(detourCandidates(O, D, []), []);
});

test('findDetour: 실패한 호출은 건너뛰고, 처음 통과한 가장 좋은 경로를 고른다', async () => {
  let calls = 0;
  const r = await findDetour({ origin: O, destination: D, blockers: [blocker],
    fetch: async via => { calls++; if (calls === 1) throw new Error('한도'); return via; },
    check: via => (via[0].lat > 35 ? 'ok' : 'bad'), passes: s => s === 'ok', score: () => 0 });
  assert.ok(r);
  assert.ok(r!.via[0].lat > 35);
  assert.ok(calls <= 3, '최대 3번만 호출');
});

test('findDetour: 모두 막히면 null', async () => {
  const r = await findDetour({ origin: O, destination: D, blockers: [blocker], fetch: async v => v, check: () => 'bad', passes: s => s === 'ok', score: () => 0 });
  assert.equal(r, null);
});

// ── 도보 ──
const walk = (pts: Point[]): WalkRoute => ({ legs: pts.slice(1).map((p, i) => ({ name: '시험로', distanceM: Math.round(distanceMeters(pts[i], p)), path: [pts[i], p] })), turns: pts.map((p, i) => ({ turnType: 11, at: p, description: `${i + 1}번 지점에서 직진` })), totalDistanceM: Math.round(pts.slice(1).reduce((s, p, i) => s + distanceMeters(pts[i], p), 0)), totalTimeS: 600 });
const ctx = { hazards: [zone], severeRain: false, hazardsFresh: true, flood: () => ({ inZone: false }), rainKnown: true };

test('도보: 막힌 경로 → 경유지로 다시 받은 경로가 검사를 통과하면 우회 정보를 만든다', async () => {
  const original = checkWalkRoute(walk([O, D]), ctx);
  assert.equal(original.status, 'blocked');
  const blockers = walkBlockers(original);
  assert.equal(blockers.length, 1); assert.equal(blockers[0].radiusM, 100);
  const found = await findDetour({ origin: O, destination: D, blockers, fetch: async via => walk([O, ...via, D]), check: r => checkWalkRoute(r, ctx), passes: c => c.status !== 'blocked', score: walkScore });
  assert.ok(found);
  assert.equal(found!.check.status, 'checked');
  const info = walkDetourInfo(original, found!);
  assert.match(info.avoided[0], /합성 하상도로/);
  assert.ok(info.extraM > 0);
  assert.equal(info.turns.length, 3);
});

test('도보: TMAP passList는 "경도,위도_경도,위도" 최대 5개', () => {
  const s = tmapPassList(Array.from({ length: 7 }, (_, i) => ({ lat: 35 + i / 1000, lng: 128 })));
  assert.equal(s.split('_').length, 5);
  assert.equal(s.split('_')[0], '128.000000,35.000000');
});

// ── 자동차 ──
const now = Date.parse('2026-12-03T10:00:00+09:00');
const opts = { trafficOk: true, trafficAt: new Date(now).toISOString(), severeRain: false, now, origin: O, destination: D };
const road = (a: Point, b: Point, name = '시험도로') => ({ name, vertexes: [a.lng, a.lat, b.lng, b.lat], distance: 100, duration: 10 });
const kakao = (pts: Point[], name?: string) => ({ routes: [{ result_code: 0, summary: { distance: 2500, duration: 300 }, sections: pts.slice(1).map((p, i) => ({ roads: [road(pts[i], p, name)] })) }] });

test('자동차: 모든 후보가 막히면 경유지 후보(DETOUR)가 선택된다', async () => {
  const initial = parseKakaoRoutes(kakao([O, D]), 'RECOMMEND');
  const blocked = selectRoute(initial, [zone], opts);
  assert.equal(blocked.status, 'blocked');
  const blockers = routeBlockers(blocked.candidates.flatMap(c => c.hazardIds), [zone]);
  assert.equal(blockers.length, 1);
  let n = 0;
  const found = await findDetour({ origin: O, destination: D, blockers,
    fetch: async via => parseKakaoRoutes(kakao([O, ...via, D]), `DETOUR${++n}`),
    check: extra => selectRoute([...initial, ...extra], [zone], opts),
    passes: r => r.candidates.some(c => c.id.startsWith('DETOUR') && c.status === 'candidate'),
    score: r => (r.status === 'candidate' ? 0 : 1) });
  assert.ok(found);
  assert.equal(found!.check.status, 'candidate');
  assert.match(found!.check.selectedId!, /^DETOUR1/);
  assert.equal(n, 1, '첫 후보로 통과하면 더 부르지 않는다');
});

test('자동차: 강한 비에 이름으로 막힌 지하차도도 우회 대상이 된다', () => {
  const [c] = parseKakaoRoutes(kakao([O, MID, D], '시험 지하차도'), 'RECOMMEND');
  const r = selectRoute([c], [], { ...opts, severeRain: true });
  assert.equal(r.status, 'blocked');
  const b = underpassBlockers(r.candidates, true);
  assert.ok(b.length >= 1); assert.match(b[0].label, /지하차도/);
  assert.deepEqual(underpassBlockers(r.candidates, false), []);
});

test('카카오내비: 우회 경로일 때만 경유지(viaPoints, 최대 3)를 넘긴다', () => {
  const plain = kakaoNaviDestination({ name: '대피소', lat: 35, lng: 128.02 });
  assert.equal('viaPoints' in plain, false);
  const via = Array.from({ length: 4 }, (_, i) => ({ lat: 35.003, lng: 128.005 + i / 1000 }));
  const withVia = kakaoNaviDestination({ name: '대피소', lat: 35, lng: 128.02, via }) as { viaPoints?: { name: string; x: number; y: number }[] };
  assert.equal(withVia.viaPoints?.length, 3);
  assert.deepEqual(withVia.viaPoints?.[0], { name: '우회 지점 1', x: 128.005, y: 35.003 });
});

test('외부 내비 연결: DETOUR가 아닌 경로는 경유지를 붙이지 않는다', () => {
  const shelter = { id: 's1', name: '시험 대피소', lat: D.lat, lng: D.lng } as never;
  const t = Date.now();
  const route = (selectedId: string): LiveRoute => ({ source: '시험', distanceKm: 2.5, durationMinutes: 5, path: [O, D], status: 'candidate', message: '', checkedAt: new Date(t - 1000).toISOString(), expiresAt: new Date(t + 60_000).toISOString(), selectedId, candidates: [{ id: selectedId, status: 'candidate' } as never], avoidedHazards: 0, hazards: [], limitations: [], destination: D, detour: { via: [{ lat: 35.003, lng: 128.01 }], avoided: ['x'] } });
  const a = navigationHandoff(route('DETOUR1-0'), shelter, false, false, t);
  const b = navigationHandoff(route('RECOMMEND-0'), shelter, false, false, t);
  assert.equal(a.allowed, true); assert.equal(b.allowed, true);
  assert.equal(a.destination?.via?.length, 1);
  assert.equal(b.destination?.via, undefined);
});
