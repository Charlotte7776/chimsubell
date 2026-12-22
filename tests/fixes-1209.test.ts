// 12-09 전북대 실측 뒤 고친 것: 마지막 위치 기억, 대피시설 창 우회 경유지, 막혔을 때 문구, 우회 후보 확대.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveLastLocation, readLastLocation, LAST_LOCATION_KEY, LAST_LOCATION_MAX_AGE_MS } from '../src/domain/lastLocation';
import { detourCandidates, roadDirectionAt, DETOUR_POLICY, findDetour } from '../src/domain/detour';
import { navigationHandoff } from '../src/domain/navigationHandoff';
import { distanceMeters } from '../src/domain/routing';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

test('마지막 위치: 약 100m 단위로 저장하고 다음 실행 때 읽는다', () => {
  const s = mem(); const now = Date.parse('2026-12-09T05:00:00Z');
  saveLastLocation(s, { lat: 35.846912, lng: 127.129348 }, now);
  const raw = JSON.parse(s.m.get(LAST_LOCATION_KEY)!);
  assert.equal(raw.lat, 35.847); assert.equal(raw.lng, 127.129);
  assert.deepEqual(readLastLocation(s, now + 3600_000), { lat: 35.847, lng: 127.129 });
});

test('마지막 위치: 30일 지나거나, 국외·깨진 값이면 쓰지 않는다(기본 위치로 시작)', () => {
  const s = mem(); const now = Date.parse('2026-12-09T05:00:00Z');
  saveLastLocation(s, { lat: 35.8, lng: 127.1 }, now);
  assert.equal(readLastLocation(s, now + LAST_LOCATION_MAX_AGE_MS + 1000), null);
  saveLastLocation(s, { lat: 40.7, lng: -74 }, now); // 국외는 저장 안 함(이전 값 유지)
  assert.equal(JSON.parse(s.m.get(LAST_LOCATION_KEY)!).lat, 35.8);
  s.setItem(LAST_LOCATION_KEY, '{깨짐'); assert.equal(readLastLocation(s, now), null);
  s.setItem(LAST_LOCATION_KEY, JSON.stringify({ lat: 35.8, lng: 127.1, savedAt: '2027-01-01T00:00:00Z' })); assert.equal(readLastLocation(s, now), null, '미래 시각');
  assert.equal(readLastLocation(undefined, now), null);
});

test('앱: GPS 확인·지역 직접 선택만 기억하고, 관제 지역 클릭은 기억하지 않는다', () => {
  const ctx = readFileSync('src/AppContext.tsx', 'utf8'), picker = readFileSync('src/components/LocationPicker.tsx', 'utf8'), dash = readFileSync('src/Dashboard.tsx', 'utf8');
  assert.match(ctx, /readLastLocation\(safeLocalStorage\(\)\)\?\?DEFAULT_LOCATION/);
  assert.match(ctx, /setHasGpsLocation\(true\);saveLastLocation/);
  assert.match(ctx, /if\(options\?\.remember\)saveLastLocation/);
  assert.match(picker, /chooseLocation\(selected, \{ remember: true \}\)/);
  assert.doesNotMatch(dash, /remember/);
});

// ── 우회 후보 ──
const O = { lat: 35.8455, lng: 127.1330 }, D = { lat: 35.83705, lng: 127.13627 };
const B = { at: { lat: 35.84147, lng: 127.13890 }, radiusM: 70, label: '시험 통제' };
// 남북으로 뻗은 막힌 도로(위험 지점을 지나감)
const northSouth = Array.from({ length: 9 }, (_, i) => ({ lat: 35.8450 - i * 0.0008, lng: 127.1389 }));

test('우회 후보: 600m 띄운 후보까지 만든다', () => {
  assert.deepEqual([...DETOUR_POLICY.offsetsM], [150, 350, 600]);
  const c = detourCandidates({ lat: 35, lng: 128 }, { lat: 35, lng: 128.02 }, [{ at: { lat: 35, lng: 128.01 }, radiusM: 100, label: 'x' }]);
  assert.equal(c.length, 6);
  assert.ok(Math.abs(distanceMeters(c[5][0], { lat: 35, lng: 128.01 }) - 730) < 5);
});

test('우회 후보: 막힌 도로 방향을 알면 도로에 수직인 후보도 더한다', () => {
  const dir = roadDirectionAt(B.at, [northSouth]);
  assert.ok(dir && Math.abs(dir.x) < 0.05 && Math.abs(Math.abs(dir.y) - 1) < 0.05, '남북 방향');
  const plain = detourCandidates(O, D, [B]), withRoad = detourCandidates(O, D, [B], DETOUR_POLICY, [northSouth]);
  assert.ok(withRoad.length > plain.length, `${withRoad.length} > ${plain.length}`);
  // 도로 수직 후보는 위험 지점과 위도가 거의 같고 동서로만 밀린다
  assert.ok(withRoad.some(v => Math.abs(v[0].lat - B.at.lat) < 1e-4 && Math.abs(v[0].lng - B.at.lng) > 0.002));
  assert.equal(roadDirectionAt(B.at, [[{ lat: 36, lng: 128 }, { lat: 36.001, lng: 128 }]]), null, '먼 경로는 무시');
});

test('findDetour: maxTries 만큼 보고, 도로 방향 후보로 찾을 수 있다', async () => {
  let calls = 0;
  const r = await findDetour({ origin: O, destination: D, blockers: [B], maxTries: 5, paths: [northSouth],
    fetch: async via => { calls++; return via; },
    check: via => (Math.abs(via[0].lat - B.at.lat) < 1e-4 && via[0].lng < B.at.lng ? 'ok' : 'bad'), passes: s => s === 'ok', score: () => 0 });
  assert.ok(r, '도로 수직(서쪽) 후보로 통과'); assert.ok(calls <= 5);
});

test('서버: 자동차 우회는 최대 5번, 막힌 경로 방향을 넘긴다', () => {
  const server = readFileSync('server.ts', 'utf8');
  assert.match(server, /findDetour\(\{origin:from,destination:to,blockers,maxTries:5,paths:blocked\.map\(c=>c\.path\)/);
});

// ── 내비 연결 ──
const shelter: any = { id: 's1', name: '시험 대피소', lat: 35.837, lng: 127.136, type: 'shelter' };
const base = (status: string): any => ({ status, checkedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 300000).toISOString(), candidates: [], path: [], destination: { lat: 35.837, lng: 127.136 } });

test('내비 연결: 모두 막혔으면 다시 검사가 아니라 이유를 말한다', () => {
  const blocked = navigationHandoff(base('blocked'), shelter, false, false);
  assert.equal(blocked.allowed, false); assert.match(blocked.reason, /피하는 길을 찾지 못해/);
  const unverified = navigationHandoff(base('unverified'), shelter, false, false);
  assert.match(unverified.reason, /검증이 보류/);
  assert.match(navigationHandoff(base('blocked'), shelter, true, false).reason, /다시 검사한 뒤/, '오래된 결과는 재검사 안내');
  assert.match(navigationHandoff(null, shelter, false, false).reason, /다시 검사한 뒤/);
});

test('대피시설 창: 검사한 우회 경로면 경유지까지 카카오내비에 넘긴다', () => {
  const src = readFileSync('src/components/FacilityDirections.tsx', 'utf8');
  assert.match(src, /navigationHandoff\(liveRoute,shelter,routeExpired,synthetic\)/);
  assert.match(src, /const dest=checkedHere&&handoff\?\.allowed\?handoff\.destination:d/);
  assert.match(src, /위험 구간 검사하고 우회 길 받기/);
  assert.match(src, /disabled=\{!gate\.allowed\|\|!mobile\|\|!ready\|\|blockedHere/);
});

// ── 다른 후보(최단 시간 등)를 골랐을 때 경유지 ──
import { safePathVia } from '../src/domain/navigationHandoff';
test('안전한 다른 후보를 골랐으면, 막힌 길과 가장 먼 지점을 경유지로 넘긴다', () => {
  const blockedPath = Array.from({ length: 11 }, (_, i) => ({ lat: 35.846 - i * 0.0009, lng: 127.1389 }));
  // 가운데 구간만 동쪽(약 200m)으로 돌아가는 안전한 길
  const safe = blockedPath.map((p, i) => (i >= 3 && i <= 7 ? { lat: p.lat, lng: 127.1411 } : p));
  const via = safePathVia({ selectedId: 'TIME-0', path: safe, candidates: [{ id: 'RECOMMEND-0', status: 'blocked', path: blockedPath }, { id: 'TIME-0', status: 'candidate', path: safe }] as any });
  assert.ok(via.length >= 1 && via.length <= 2, String(via.length));
  assert.ok(via.every(v => Math.abs(v.lng - 127.1411) < 1e-9), '경유지는 안전한 길의 돌아가는 구간 위');
  assert.ok(via.length < 2 || via[0].lat > via[1].lat, '진행 순서대로');
  // 막힌 후보가 없거나, 고른 길이 막힌 길과 같으면 경유지 없음
  assert.deepEqual(safePathVia({ selectedId: 'TIME-0', path: safe, candidates: [{ id: 'TIME-0', status: 'candidate', path: safe }] as any }), []);
  assert.deepEqual(safePathVia({ selectedId: 'TIME-0', path: blockedPath, candidates: [{ id: 'RECOMMEND-0', status: 'blocked', path: blockedPath }] as any }), []);
});
test('내비 연결: 우회(DETOUR)가 아니어도 다른 후보를 골랐으면 safePathVia를 쓴다', () => {
  assert.match(readFileSync('src/domain/navigationHandoff.ts', 'utf8'), /route\.detour\.via\.filter\(validPoint\)\.slice\(0,3\):safePathVia\(route\)/);
  assert.match(readFileSync('src/components/LocationIntroduction.tsx', 'utf8'), /마지막 위치\(약 100m 단위\)만 이 휴대폰에 저장/);
});
// ── 정각 직후 예보 공백 ──
import { rollForecast, nextForecastBoundary } from '../src/domain/forecastRoll';
import { forecastPresentation } from '../src/domain/forecastPresentation';
import { SharedCache } from '../src/server/sharedCache';
const wx: any = { ok: true, observedAt: '2026-12-09T05:00:00.000Z', currentRainfall: 0.4, forecastIssuedAt: '2026-12-09T05:00:00.000Z', forecastAt: '2026-12-09T06:00:00.000Z', expectedRainfall1h: 1, forecastAmount: { kind: 'exact', mm: 1 },
  hourly: [{ at: '2026-12-09T06:00:00.000Z', rainfall: 1, amount: { kind: 'exact', mm: 1 } }, { at: '2026-12-09T07:00:00.000Z', rainfall: 2, amount: { kind: 'exact', mm: 2 } }] };

test('예보: 대상 시각(15:00)이 지나면 같은 발표의 다음 시각(16:00) 값으로 넘긴다', () => {
  const before = Date.parse('2026-12-09T05:59:00Z'), after = Date.parse('2026-12-09T06:05:00Z');
  assert.equal(rollForecast(wx, before), wx, '지나기 전엔 그대로(같은 객체)');
  const r = rollForecast(wx, after);
  assert.equal(r.forecastAt, '2026-12-09T07:00:00.000Z'); assert.equal(r.expectedRainfall1h, 2); assert.equal(r.forecastIssuedAt, wx.forecastIssuedAt, '발표 시각은 그대로');
  assert.equal(forecastPresentation(wx, { now: after }).state, 'target-passed', '고치기 전 상태 재현');
  assert.equal(forecastPresentation(r, { now: after }).ready, true);
  // 다음 시각도 없으면 그대로(값을 지어내지 않음)
  assert.equal(rollForecast(wx, Date.parse('2026-12-09T07:05:00Z')), wx);
  assert.equal(nextForecastBoundary(wx, before), Date.parse('2026-12-09T06:00:00Z'));
});

test('서버: 예보 대상 시각이 지난 날씨 캐시는 10분 전이라도 다시 받는다', async () => {
  let now = 0, loads = 0; const c = new SharedCache<number>(600_000, 10, () => now);
  const fresh = (v: number, t: number) => v > t;
  await c.get('k', async () => { loads++; return 100; }, fresh);
  now = 50; await c.get('k', async () => { loads++; return 200; }, fresh); assert.equal(loads, 1);
  now = 150; assert.equal(await c.get('k', async () => { loads++; return 999; }, fresh), 999); assert.equal(loads, 2);
  const server = readFileSync('server.ts', 'utf8'); assert.match(server, /weatherFeeds\.weather\(coords\), \(value, now\) =>/);
  assert.match(readFileSync('src/AppContext.tsx', 'utf8'), /weather:rollForecast\(rawLiveData\.weather,clock\)/);
});