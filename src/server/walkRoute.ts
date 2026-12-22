// 11-23 도보 경로: TMAP 보행자 길찾기(SK open API Free, 하루 1,000건). 키는 서버 .env의 TMAP_APP_KEY에만 둔다.
// 같은 출발·도착(약 10m 단위)은 10분간 재사용하고, 하루 호출은 WALK_POLICY.dailyCap에서 멈춘다(무료 한도 안쪽).
import type { Point } from '../domain/routing';
import type { WalkLeg, WalkRoute, WalkTurn } from '../domain/walkRouteCheck';

export const WALK_POLICY = { url: 'https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1', timeoutMs: 15_000, cacheMs: 10 * 60_000, dailyCap: 800, maxKm: 10 } as const;

type Feature = { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> };
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 80) : '');
const pt = (c: unknown): Point | null => (Array.isArray(c) && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1])) ? { lng: Number(c[0]), lat: Number(c[1]) } : null);

/** TMAP GeoJSON → 검사용 구간·안내점. 형식이 어긋난 항목은 버린다. */
export function parseTmapPedestrian(json: unknown): WalkRoute {
  const features: Feature[] = Array.isArray((json as { features?: unknown })?.features) ? (json as { features: Feature[] }).features : [];
  const legs: WalkLeg[] = [], turns: WalkTurn[] = [];
  let totalDistanceM = 0, totalTimeS = 0;
  for (const f of features) {
    const p = f.properties ?? {}, g = f.geometry ?? {};
    if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
      const path = g.coordinates.map(pt).filter((x): x is Point => !!x);
      if (path.length >= 2) legs.push({ name: str(p.name), distanceM: num(p.distance) || 0, facilityType: Number.isFinite(num(p.facilityType)) ? num(p.facilityType) : undefined, roadType: Number.isFinite(num(p.roadType)) ? num(p.roadType) : undefined, path });
    } else if (g.type === 'Point') {
      const at = pt(g.coordinates);
      if (p.pointType === 'SP') { totalDistanceM = num(p.totalDistance) || 0; totalTimeS = num(p.totalTime) || 0; }
      if (at && Number.isFinite(num(p.turnType))) turns.push({ turnType: num(p.turnType), at, description: str(p.description) });
    }
  }
  return { legs, turns, totalDistanceM, totalTimeS };
}

const cache = new Map<string, { at: number; route: WalkRoute }>();
let day = '', calls = 0;
const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
export const walkUsage = () => ({ day, calls, cap: WALK_POLICY.dailyCap });

// 12-03 회피 경로: via(경유지, 최대 5개)를 TMAP passList("경도,위도_경도,위도")로 넘긴다.
export function tmapPassList(via: Point[]): string {
  return via.slice(0, 5).map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join('_');
}

/** 12-07 휠체어·유모차: TMAP 보행자 searchOption 30 = 최단거리 + 계단 제외(실호출로 계단 구간이 빠지는 것 확인). */
export const tmapSearchOption = (stairFree: boolean) => (stairFree ? '30' : '0');

export async function fetchWalkRoute(from: Point, to: Point, now = Date.now(), via: Point[] = [], stairFree = false): Promise<WalkRoute> {
  const key = process.env.TMAP_APP_KEY;
  if (!key) throw new Error('도보 경로 키가 설정되지 않았습니다.');
  const id = [from.lat, from.lng, to.lat, to.lng, ...via.flatMap(p => [p.lat, p.lng])].map(v => v.toFixed(4)).join(',') + (stairFree ? '|nostairs' : '');
  const hit = cache.get(id);
  if (hit && now - hit.at < WALK_POLICY.cacheMs) return hit.route;
  if (kstDay(now) !== day) { day = kstDay(now); calls = 0; }
  if (calls >= WALK_POLICY.dailyCap) throw new Error('오늘 도보 경로 조회 한도에 도달했습니다. 카카오맵 도보 길찾기를 이용하세요.');
  calls++;
  const body = new URLSearchParams({ startX: String(from.lng), startY: String(from.lat), endX: String(to.lng), endY: String(to.lat), startName: '출발', endName: '대피시설', reqCoordType: 'WGS84GEO', resCoordType: 'WGS84GEO', searchOption: tmapSearchOption(stairFree) });
  if (via.length) body.set('passList', tmapPassList(via));
  const response = await fetch(WALK_POLICY.url, { method: 'POST', body, signal: AbortSignal.timeout(WALK_POLICY.timeoutMs), headers: { appKey: key, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!response.ok) throw new Error(response.status === 429 ? '도보 경로 조회 한도에 도달했습니다.' : `도보 경로 조회 실패(${response.status})`);
  const route = parseTmapPedestrian(await response.json());
  if (!route.legs.length) throw new Error('도보 경로를 찾지 못했습니다.');
  if (cache.size > 500) cache.clear();
  cache.set(id, { at: now, route });
  return route;
}
