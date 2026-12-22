// 12-03 본선 심사 피드백(침수 구간 회피 경로): 경로가 위험 지점과 겹치면, 위험 지점을
// 출발→도착 방향의 왼쪽·오른쪽으로 밀어낸 '경유지'를 넣어 경로를 다시 받는다.
// 길찾기 API(카카오·TMAP)에는 임의 구역 회피 옵션이 없어서 경유지로 돌아가게 유도한다.
// 다시 받은 경로도 원래와 같은 검사를 거쳐야 하며, 이 모듈은 '안전'을 판정하지 않는다.
import { distanceMeters, validPoint, type Point } from './routing';
import type { WalkCheck, WalkRoute } from './walkRouteCheck';
import type { RiskZone, RouteCandidate } from '../types';

export type Blocker = { at: Point; radiusM: number; label: string };
export const DETOUR_POLICY = {
  // 12-09 전북대 실측: 공대→금암초에서 150·350m 경유지가 모두 같은 길로 되돌아와 '모든 후보 제외'가 났다 → 600m 추가.
  offsetsM: [150, 350, 600],   // 위험 반경 바깥으로 더 띄울 거리
  bufferM: 30,            // 경로 검사 완충거리와 맞춤
  maxBlockers: 3,         // 카카오내비 경유지 최대 3개
  maxTries: 3,            // 무료 호출 한도 보호
  maxDetourRatio: 1.8,    // 원래 직선거리 대비 경유지 경로 길이 상한(너무 먼 우회는 버림)
} as const;

const M_PER_DEG = 111_195;
function shift(p: Point, eastM: number, northM: number): Point {
  return { lat: p.lat + northM / M_PER_DEG, lng: p.lng + eastM / (M_PER_DEG * Math.cos(p.lat * Math.PI / 180)) };
}

/** 막힌 경로에서 위험 지점과 가장 가까운 곳의 도로 진행 방향(동·북 단위벡터). 못 구하면 null. */
export function roadDirectionAt(at: Point, paths: Point[][] = []): { x: number; y: number } | null {
  let best: { d: number; a: Point; b: Point } | null = null;
  for (const path of paths) for (let i = 0; i < path.length; i++) {
    const p = path[i]; if (!validPoint(p)) continue;
    const d = distanceMeters(at, p);
    if (best && d >= best.d) continue;
    const a = path[Math.max(0, i - 2)], b = path[Math.min(path.length - 1, i + 2)];
    if (validPoint(a) && validPoint(b)) best = { d, a, b };
  }
  if (!best || best.d > 300) return null;
  const cos = Math.cos(at.lat * Math.PI / 180);
  const x = (best.b.lng - best.a.lng) * M_PER_DEG * cos, y = (best.b.lat - best.a.lat) * M_PER_DEG, len = Math.hypot(x, y);
  return len < 5 ? null : { x: x / len, y: y / len };
}

/** 위험 지점들을 출발→도착 선(그리고 막힌 도로)의 한쪽으로 밀어낸 경유지 묶음 후보. 짧은 우회부터. */
export function detourCandidates(origin: Point, destination: Point, blockers: Blocker[], policy = DETOUR_POLICY, paths: Point[][] = []): Point[][] {
  if (!validPoint(origin) || !validPoint(destination)) return [];
  const cos = Math.cos(origin.lat * Math.PI / 180);
  const dx = (destination.lng - origin.lng) * M_PER_DEG * cos, dy = (destination.lat - origin.lat) * M_PER_DEG;
  const len = Math.hypot(dx, dy);
  if (len < 50) return [];
  const unique: Blocker[] = [];
  for (const b of blockers) {
    if (!validPoint(b.at) || !Number.isFinite(b.radiusM) || b.radiusM < 0) continue;
    if (!unique.some(u => distanceMeters(u.at, b.at) < 30)) unique.push(b);
  }
  const ordered = unique.sort((a, b) => distanceMeters(origin, a.at) - distanceMeters(origin, b.at)).slice(0, policy.maxBlockers);
  if (!ordered.length) return [];
  // 밀어낼 방향: 출발→도착 선의 왼쪽. 12-09: 막힌 도로가 그 선과 비스듬하면 도로에 수직인 방향도 같이 본다.
  const lineSide = ordered.map(() => ({ x: -dy / len, y: dx / len }));
  const roadSide = ordered.map(b => { const r = roadDirectionAt(b.at, paths); return r ? { x: -r.y, y: r.x } : null; });
  const sides: { x: number; y: number }[][] = [lineSide];
  if (roadSide.every(Boolean)) {
    const rs = roadSide as { x: number; y: number }[];
    // 출발→도착 방향과 거의 같으면(10° 이내) 같은 후보라 넣지 않는다.
    if (rs.some((r, i) => Math.abs(r.x * lineSide[i].x + r.y * lineSide[i].y) < Math.cos(10 * Math.PI / 180))) sides.push(rs);
  }
  const out: { via: Point[]; length: number }[] = [];
  for (const dirs of sides) for (const offset of policy.offsetsM) for (const side of [1, -1]) {
    const via = ordered.map((b, i) => { const d = (b.radiusM + policy.bufferM + offset) * side; return shift(b.at, dirs[i].x * d, dirs[i].y * d); });
    if (!via.every(validPoint)) continue;
    // 경유지가 다른 위험 지점 반경 안에 떨어지면 버린다.
    if (via.some(v => unique.some(b => distanceMeters(v, b.at) <= b.radiusM + policy.bufferM))) continue;
    // 이미 있는 후보와 60m 안이면 같은 후보로 본다.
    if (out.some(o => o.via.every((p, i) => distanceMeters(p, via[i]) < 60))) continue;
    const pts = [origin, ...via, destination];
    const length = pts.slice(1).reduce((s, p, i) => s + distanceMeters(pts[i], p), 0);
    if (length > len * policy.maxDetourRatio + 400) continue;
    out.push({ via, length });
  }
  return out.sort((a, b) => a.length - b.length).map(c => c.via);
}

/** 후보 경유지로 경로를 다시 받아 검사하고, 통과한 것 중 가장 좋은 하나를 고른다. */
export async function findDetour<R, C>(opts: {
  origin: Point; destination: Point; blockers: Blocker[];
  fetch: (via: Point[]) => Promise<R>;
  check: (route: R) => C;
  passes: (check: C) => boolean;
  score: (check: C) => number; // 작을수록 좋음
  maxTries?: number;
  paths?: Point[][]; // 막힌 경로(도로 방향 계산용)
}): Promise<{ via: Point[]; route: R; check: C; tried: number } | null> {
  const candidates = detourCandidates(opts.origin, opts.destination, opts.blockers, DETOUR_POLICY, opts.paths).slice(0, opts.maxTries ?? DETOUR_POLICY.maxTries);
  let best: { via: Point[]; route: R; check: C } | null = null, tried = 0;
  for (const via of candidates) {
    tried++;
    let route: R;
    try { route = await opts.fetch(via); } catch { continue; }
    const check = opts.check(route);
    if (!opts.passes(check)) continue;
    if (!best || opts.score(check) < opts.score(best.check)) best = { via, route, check };
    if (opts.score(check) === 0) break; // 후보는 짧은 우회부터라 더 볼 필요 없음
  }
  return best ? { ...best, tried } : null;
}

// ── 도보 ──
export type WalkDetour = { via: Point[]; avoided: string[]; originalTitle: string; originalDistanceM: number; extraM: number; turns: string[]; tried: number };
export function walkBlockers(check: WalkCheck): Blocker[] {
  return check.findings.filter(f => f.level === 'block' && f.at).map(f => ({ at: f.at!, radiusM: f.radiusM ?? 30, label: f.text }));
}
// 12-07 Codex 점검: 계단 제외로 찾을 때 같은 상태면 계단이 남은 후보를 뒤로(계단 없는 후보를 보고도 앞 후보를 고르던 문제).
export const walkScore = (c: WalkCheck & { stairFree?: boolean }) => ({ checked: 0, caution: 1, unverified: 2, blocked: 9 })[c.status] + (c.stairFree && c.findings.some(f => f.kind === 'stairs') ? 0.5 : 0);
export function walkDetourInfo(original: WalkCheck, found: { via: Point[]; route: WalkRoute; check: WalkCheck; tried: number }): WalkDetour {
  return {
    via: found.via,
    avoided: original.findings.filter(f => f.level === 'block').map(f => f.text).slice(0, 3),
    originalTitle: original.title,
    originalDistanceM: original.distanceM,
    extraM: Math.max(0, found.check.distanceM - original.distanceM),
    // TMAP 회전 안내 문장(검사한 그 경로). 외부 앱은 길을 다시 계산하므로 화면에 직접 보여 준다.
    // 12-07 Codex 점검: 15개에서 자르면 목적지까지 뒷부분이 사라졌다 → 전부(안전 상한 80). 화면은 접어서 보여 준다.
    turns: found.route.turns.map(t => t.description).filter(Boolean).slice(0, 80),
    tried: found.tried,
  };
}

// ── 자동차 ──
/** 막힌 후보들이 겹친 위험정보(지점·반경)를 경유지 계산용으로 모은다. */
export function routeBlockers(hazardIds: string[], hazards: RiskZone[]): Blocker[] {
  const ids = new Set(hazardIds);
  return hazards.filter(z => ids.has(z.id) && validPoint(z)).map(z => ({ at: { lat: z.lat, lng: z.lng }, radiusM: Math.min(z.radius ?? 100, 2000), label: `${z.name} ${z.type}` }));
}
/** 강한 비에서 이름으로 막힌 지하차도 구간(위험정보 id 없음)의 가운데 점. */
export function underpassBlockers(candidates: RouteCandidate[], severeRain: boolean): Blocker[] {
  if (!severeRain) return [];
  const out: Blocker[] = [];
  for (const c of candidates) for (const check of c.segmentChecks ?? []) {
    if (check.status !== 'blocked' || !check.underpassByName || check.hazardIds.length) continue;
    const path = c.roadSegments?.find(s => s.id === check.segmentId)?.path;
    const mid = path?.[Math.floor(path.length / 2)];
    if (mid && validPoint(mid)) out.push({ at: mid, radiusM: 50, label: `${check.roadName || '지하차도'} (강한 비)` });
  }
  return out;
}
