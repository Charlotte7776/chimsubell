// 11-23 도보 경로 위험 검사. TMAP 보행자 경로의 모든 구간을
// ① 받은 침수·통제 정보(UTIC·확인된 제보) ② 홍수위험지도 침수 예상 구역(100년 빈도) ③ 지하보도·계단·교량과 대조한다.
// 결과는 '확인한 자료 범위에서'의 판단이며 '안전'이라고 말하지 않는다.
import type { RiskZone } from '../types';
import { distanceMeters, intersectsHazard, type Point } from './routing';
import { nonWeatherClosure } from './risk';

export type WalkLeg = { name: string; distanceM: number; facilityType?: number; roadType?: number; path: Point[] };
export type WalkTurn = { turnType: number; at: Point; description: string };
export type WalkRoute = { legs: WalkLeg[]; turns: WalkTurn[]; totalDistanceM: number; totalTimeS: number };
export type FloodLookup = (lat: number, lng: number) => { inZone: boolean; depthLabel?: string; minDepthM?: number } | null;
export type WalkFinding = { kind: 'hazard' | 'flood-zone' | 'underground' | 'stairs' | 'bridge'; level: 'block' | 'caution' | 'info'; text: string; at?: Point; radiusM?: number };
export type WalkCheck = {
  status: 'blocked' | 'caution' | 'checked' | 'unverified';
  title: string; findings: WalkFinding[]; distanceM: number; minutes: number; path: Point[];
  floodZoneM: number; checkedLegs: number; limits: string[];
};

export const WALK_CHECK_POLICY = { hazardBufferM: 20, sampleM: 25, underground: [14, 18], bridge: [1], undergroundTurns: [126], stairTurns: [127, 129], stairFacility: [17], stairMergeM: 30 } as const;

/** 구간을 sampleM 간격으로 쪼갠 점들(양 끝 포함). */
export function samplePath(path: Point[], stepM: number = WALK_CHECK_POLICY.sampleM): Point[] {
  const out: Point[] = path.length ? [path[0]] : [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = distanceMeters(a, b), n = Math.max(1, Math.ceil(d / stepM));
    for (let k = 1; k <= n; k++) out.push({ lat: a.lat + (b.lat - a.lat) * k / n, lng: a.lng + (b.lng - a.lng) * k / n });
  }
  return out;
}

// 11-24 점검: rainKnown=false(강수 미수신)·침수지도 범위 밖 구간이 있으면 '겹치는 위험 없음' 대신 '확인 보류'(Codex). 차로 공사·사고 통제는 도보 '참고'로만(Claude).
// 12-07 휠체어 경로: TMAP은 계단을 안내 지점(turnType 127·129) 없이 구간(facilityType 17)으로만 주기도 한다 → 둘 다 본다.
// stairFree(계단 제외로 받은 경로)인데도 계단이 남으면 '참고'가 아니라 '주의'로 올린다.
function stairFinding(at: Point | undefined, stairFree: boolean, name = ''): WalkFinding {
  return stairFree
    ? { kind: 'stairs', level: 'caution', text: `계단 없는 길을 요청했지만 계단 구간이 남아 있어요${name ? ` (${name})` : ''} · 현장 확인 필요`, at }
    : { kind: 'stairs', level: 'info', text: `계단 구간${name ? ` (${name})` : ''} · 휠체어·유모차는 다른 길 확인`, at };
}

export function checkWalkRoute(route: WalkRoute, ctx: { hazards: RiskZone[]; flood?: FloodLookup; severeRain: boolean; hazardsFresh: boolean; rainKnown?: boolean; stairFree?: boolean }): WalkCheck {
  const stairFree = ctx.stairFree === true;
  const nearStairs = (p: Point) => findings.some(f => f.kind === 'stairs' && f.at && distanceMeters(f.at, p) <= WALK_CHECK_POLICY.stairMergeM);
  const findings: WalkFinding[] = [], path = route.legs.flatMap((l, i) => (i ? l.path.slice(1) : l.path));
  const hitIds = new Set<string>();
  let floodZoneM = 0, deepest: { label: string; m: number } | null = null, firstFlood: Point | undefined, floodSamples = 0, floodUncovered = 0;
  for (const leg of route.legs) {
    for (const zone of ctx.hazards) {
      if (hitIds.has(zone.id)) continue;
      try { if (intersectsHazard(leg.path, zone, WALK_CHECK_POLICY.hazardBufferM)) { hitIds.add(zone.id); const works = nonWeatherClosure(zone); findings.push({ kind: 'hazard', level: works ? 'info' : 'block', text: works ? `${zone.name} 차량 통제(공사·사고 등, 침수 아님) 근처 · 보행은 현장 안내 확인` : `${zone.name} ${zone.type} 구간과 겹침`, at: { lat: zone.lat, lng: zone.lng }, radiusM: zone.radius ?? 100 }); } } catch { /* 도형 오류 위험정보는 건너뛴다 */ }
    }
    if (ctx.flood) {
      const pts = samplePath(leg.path);
      for (let i = 1; i < pts.length; i++) {
        const mid = { lat: (pts[i - 1].lat + pts[i].lat) / 2, lng: (pts[i - 1].lng + pts[i].lng) / 2 }, z = ctx.flood(mid.lat, mid.lng);
        floodSamples++; if (z === null || (z as { covered?: boolean }).covered === false) floodUncovered++;
        if (!z?.inZone) continue;
        floodZoneM += distanceMeters(pts[i - 1], pts[i]); firstFlood ??= mid;
        if (z.depthLabel && (!deepest || (z.minDepthM ?? 0) > deepest.m)) deepest = { label: z.depthLabel, m: z.minDepthM ?? 0 };
      }
    }
    const ft = leg.facilityType;
    if (ft !== undefined && (WALK_CHECK_POLICY.underground as readonly number[]).includes(ft)) findings.push({ kind: 'underground', level: ctx.severeRain ? 'block' : 'caution', text: `지하보도 통과${leg.name ? ` (${leg.name})` : ''}${ctx.severeRain ? ' · 강한 비에서는 피하세요' : ''}`, at: leg.path[0] });
    if (ft !== undefined && (WALK_CHECK_POLICY.stairFacility as readonly number[]).includes(ft) && leg.path[0] && !nearStairs(leg.path[0])) findings.push(stairFinding(leg.path[0], stairFree, leg.name));
    if (ft !== undefined && (WALK_CHECK_POLICY.bridge as readonly number[]).includes(ft)) findings.push({ kind: 'bridge', level: 'info', text: `교량 통과${leg.name ? ` (${leg.name})` : ''} · 하천 수위를 확인하세요`, at: leg.path[0] });
  }
  for (const t of route.turns) {
    if ((WALK_CHECK_POLICY.undergroundTurns as readonly number[]).includes(t.turnType) && !findings.some(f => f.kind === 'underground')) findings.push({ kind: 'underground', level: ctx.severeRain ? 'block' : 'caution', text: `지하보도 진입${ctx.severeRain ? ' · 강한 비에서는 피하세요' : ''}`, at: t.at });
    if ((WALK_CHECK_POLICY.stairTurns as readonly number[]).includes(t.turnType) && !nearStairs(t.at)) findings.push(stairFinding(t.at, stairFree));
  }
  // 11-23 Codex 지적: 구역 경계를 20m만 스쳐도 '위험 없음'이 나왔다 → 조금이라도 지나면 주의.
  if (floodZoneM > 0) findings.push({ kind: 'flood-zone', level: 'caution', text: `침수 예상 구역 약 ${Math.max(10, Math.round(floodZoneM / 10) * 10)}m 통과${deepest ? ` (최대 ${deepest.label})` : ''}`, at: firstFlood });
  const order = { block: 0, caution: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.level] - order[b.level]);
  const blocked = findings.some(f => f.level === 'block'), caution = findings.some(f => f.level === 'caution');
  // 11-23 Codex 지적: 침수 예상 구역 자료가 빠졌는데 '위험 없음'으로 보이면 안 된다 → 통제 자료가 오래된 경우와 같이 '확인 보류'.
  const floodGap = !ctx.flood || (floodSamples > 0 && floodUncovered > 0), rainGap = ctx.rainKnown === false;
  const status: WalkCheck['status'] = blocked ? 'blocked' : !ctx.hazardsFresh || floodGap || rainGap ? 'unverified' : caution ? 'caution' : 'checked';
  const title = status === 'blocked' ? '이 도보 경로는 피하세요' : status === 'unverified' ? (!ctx.hazardsFresh ? '통제 자료가 최신이 아니어서 확인 보류' : !ctx.flood ? '침수 예상 구역 자료를 불러오지 못해 확인 보류' : floodGap ? '일부 구간이 침수 예상 구역 자료 범위 밖이라 확인 보류' : '강수 자료를 받지 못해 확인 보류') : status === 'caution' ? '주의 구간이 있는 도보 경로' : '받은 정보 범위에서 겹치는 위험 없음';
  const limits = ['신고·관측되지 않은 침수와 현장 통제는 확인할 수 없습니다.', '침수 예상 구역은 100년 빈도 홍수 가정이며 지금 물에 잠겼다는 뜻이 아닙니다.', '도보 경로는 TMAP 보행자 길찾기 결과이며 실제 출입구·개방 여부는 현장에서 확인하세요.'];
  if (!ctx.flood) limits.unshift('침수 예상 구역 자료를 불러오지 못해 해당 검사는 빠졌습니다.');
  else if (floodGap) limits.unshift('경로 일부가 침수 예상 구역 자료 범위 밖입니다.');
  if (stairFree) limits.push('계단 제외는 TMAP 지도에 표시된 계단 기준입니다. 급한 경사·턱·엘리베이터 고장은 확인할 수 없습니다.');
  if (rainGap) limits.unshift('강수 자료가 없어 지하보도 위험(강한 비)을 판단하지 못했습니다.');
  return { status, title, findings, distanceM: Math.round(route.totalDistanceM || route.legs.reduce((s, l) => s + l.distanceM, 0)), minutes: Math.max(1, Math.round(route.totalTimeS / 60)), path, floodZoneM: Math.round(floodZoneM), checkedLegs: route.legs.length, limits };
}
