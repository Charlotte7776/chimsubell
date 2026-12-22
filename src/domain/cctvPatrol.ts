// 11-23 호우 때 CCTV 자동 순찰(관제 화면이 열려 있는 동안). 멘토 조언 "AI를 관제 쪽에".
// - 위험 단계가 '주의' 이상이거나 호우 관련 공식 문자가 있으면 30분마다, 침수 예상 구역 안 카메라부터 최대 6대를 AI가 판독한다.
// - 그 밖에는 담당자가 "지금 순찰"을 누를 때만. AI는 제안만 하고, 확정·대피소 상태 변경은 담당자.
export const PATROL_POLICY = { radiusKm: 3, wideRadiusKm: 10, maxCameras: 6, intervalMs: 30 * 60_000, levels: ['주의', '경계', '위험'] } as const;
export type PatrolCamera = { id: string; name: string; lat: number; lng: number; distanceKm: number; inFloodZone: boolean; depthLabel?: string };
export type PatrolResult = { stage: number | null; stageLabel: string; water: string; road: string; basis: string; note: string; compared?: boolean; trend?: string; reviewed?: boolean };

/** 침수 예상 구역 안 → 가까운 순. */
export function patrolOrder<T extends { distanceKm: number; inFloodZone: boolean }>(items: T[], max: number = PATROL_POLICY.maxCameras): T[] {
  return [...items].sort((a, b) => Number(b.inFloodZone) - Number(a.inFloodZone) || a.distanceKm - b.distanceKm).slice(0, max);
}
/** 자동 순찰을 켤 상황인가: 위험 단계 '주의' 이상 또는 최근 문자에 호우·침수·범람·통제. */
export function patrolTriggered(level: string | undefined, alertTexts: ReadonlyArray<string> = []): boolean {
  return (PATROL_POLICY.levels as readonly string[]).includes(level ?? '') || alertTexts.some(t => /호우|침수|범람|하천|지하차도|통제/.test(t)); // 넘어오는 문자는 이미 침수 관련만(floodAlertsOnly)
}
/** 담당자에게 알릴 만한 판독인가(물 보임·2단계 이상·통행 어려움). */
export function patrolAlert(r: PatrolResult | null | undefined): boolean {
  if (!r) return false;
  // 12-07: 직전 순찰보다 물이 늘었으면(지금 단계가 낮아도) 알린다.
  return (r.stage ?? 0) >= 2 || r.road === '통행 어려워 보임' || (r.stage === null && r.water === '보임') || (r.stage === 1) || r.trend === '늘어남';
}
/** 순찰 한 줄 요약(상황 요약 카드·화면 머리). */
export function patrolSummary(results: ReadonlyArray<{ name: string; result: PatrolResult | null }>): string {
  const done = results.filter(r => r.result);
  if (!done.length) return '순찰 결과 없음';
  const short = (n: string) => n.replace(/^\[[^\]]+\]\s*/, '');
  const hits = done.filter(r => patrolAlert(r.result));
  // 11-23 Codex 지적: '판단 어려움'(밤 흑백 등)·판독 실패를 '물 안 보임'으로 세지 않는다 → 직접 확인 대상으로 따로 센다.
  const unclear = done.filter(r => !patrolAlert(r.result) && r.result!.water !== '안 보임');
  const failed = results.length - done.length;
  const rest = [unclear.length ? `판단 어려움 ${unclear.length}대(${unclear.slice(0, 2).map(u => short(u.name)).join('·')}) 직접 확인` : '', failed ? `판독 실패 ${failed}대` : ''].filter(Boolean).join(' · ');
  // 11-24 Codex 점검: 물은 안 보이고 통행만 어려운 판독(사고·정체 등)까지 '물 보임'으로 셌다 → 따로 센다.
  const water = hits.filter(h => (h.result!.stage ?? 0) >= 1 || (h.result!.stage === null && h.result!.water === '보임') || h.result!.trend === '늘어남');
  const roadOnly = hits.filter(h => !water.includes(h));
  const roadText = roadOnly.length ? `통행 어려움(물 안 보임) ${roadOnly.length}대(${roadOnly.slice(0, 2).map(h => short(h.name)).join('·')})` : '';
  if (water.length) return `CCTV ${done.length}대 중 물 보임 ${water.length}대(${water.slice(0, 2).map(h => short(h.name)).join('·')})${roadText ? ' · ' + roadText : ''}${rest ? ' · ' + rest : ''}`;
  if (roadOnly.length) return `CCTV ${done.length}대 중 물 고임 안 보임 · ${roadText}${rest ? ' · ' + rest : ''}`;
  if (unclear.length || failed) return `CCTV ${results.length}대 중 물 고임 안 보임 ${done.length - unclear.length}대 · ${rest}`;
  return `CCTV ${done.length}대 모두 물 고임 안 보임(제안)`;
}
