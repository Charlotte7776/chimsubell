// 11-20 A. 대피소 주변 상황 카드: 관제 담당자가 "이 대피소 주변이 지금 어떤가"를 한 곳에서 본다.
// 모으는 자료: 가장 가까운 하천 수위관측소(단계·10분 변화), 그 자리 강수(지금·1시간 예보), 재난문자 속 통제·대피 장소 거리,
// 근처 시민 제보·관제 표시, 1km 안 도로 CCTV. 모두 이미 받는 자료이고, 여기서는 규칙으로 한 줄 요약만 만든다(AI 아님).
// 결과는 담당자 참고용이다. 대피소 상태(개방·침수됨 등)는 담당자가 버튼으로 정한다.

export type ContextTone = '위험' | '주의' | '평소' | '자료 부족';
export const SHELTER_CONTEXT_POLICY = {
  alertPlaceKm: 2, alertPlaceNearKm: 0.5, alertHours: 12, reportKm: 1, reportsForCaution: 2,
  // 기상청 비의 강도 표현: 시간당 30mm 이상 "매우 강한 비".
  rainCautionMm: 30,
  riverRiseCautionM: 0.3, // 10분 동안 30cm 넘게 오르면 주의(급상승)
} as const;

export type RiverInput = { ok: boolean; stationName?: string; riverName?: string; distanceKm?: number; waterLevel?: number; status?: string; observedAt?: string; basinMatched?: boolean; standardWatershed?: { basinName: string } | undefined };
export type RainInput = { ok: boolean; currentRainfall?: number; expectedRainfall1h?: number | null; observedAt?: string };
export type AlertInput = { id: string; issuedAt: string; text: string; places?: Array<{ name: string; action: string; lat?: number; lng?: number }> };
export type HazardInput = { lat: number; lng: number; kind?: string };
export type CctvInput = { enabled: boolean; items: Array<{ name: string; distanceKm: number }> };

export interface ShelterContext {
  tone: ContextTone; line: string; reasons: string[];
  river: { name: string; distanceKm: number | null; level: number; status: string; change10m: number | null; sameBasin: boolean; at: string } | null;
  rain: { now: number; next1h: number | null; at: string } | null;
  alertPlaces: Array<{ name: string; action: string; distanceKm: number; at: string }>;
  reports: { count: number; nearestM: number | null };
  cctv: { count: number; nearest: string | null; nearestKm: number | null; enabled: boolean };
  checkedAt: string;
}

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return 6371 * Math.hypot(x, y);
}
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function buildShelterContext(point: { lat: number; lng: number }, input: {
  river?: RiverInput | null; rain?: RainInput | null; alerts?: AlertInput[]; hazards?: HazardInput[]; cctv?: CctvInput | null;
  riverChange10m?: number | null; now?: number;
}): ShelterContext {
  const P = SHELTER_CONTEXT_POLICY, now = input.now ?? Date.now(), danger: string[] = [], caution: string[] = [];
  let tone: ContextTone = '평소';
  const raise = (t: '위험' | '주의', why: string) => { (t === '위험' ? danger : caution).push(why); if (tone !== '위험') tone = t; };

  // 11-24 점검(Claude·Codex): 거리·시각 제한 없이 어느 관측소든 '관심'이면 주의로 올렸다 → 60분 안 관측·10km 안만, '관심'은 참고로만.
  const fresh = (iso: string | undefined, min: number) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) && now - t <= min * 60_000 && t - now <= 10 * 60_000; };
  const rv = input.river?.ok && Number.isFinite(input.river.waterLevel) && fresh(input.river.observedAt, 60) && (!Number.isFinite(input.river.distanceKm) || input.river.distanceKm! <= 10) ? input.river : null;
  const river = rv ? { name: [rv.riverName, rv.stationName].filter(Boolean).join(' ') || '수위관측소', distanceKm: Number.isFinite(rv.distanceKm) ? round(rv.distanceKm!, 1) : null,
    level: round(rv.waterLevel!, 2), status: rv.status ?? '기준 없음', change10m: input.riverChange10m ?? null,
    sameBasin: !!rv.basinMatched || !!rv.standardWatershed, at: rv.observedAt ?? '' } : null;
  if (river) {
    const where = river.sameBasin ? '' : '(다른 유역일 수 있음)';
    if (['경계', '위험'].includes(river.status)) raise(river.sameBasin ? '위험' : '주의', `하천 ${river.status}${where}`);
    else if (river.status === '주의') raise('주의', `하천 ${river.status}${where}`);
    if (river.change10m !== null && river.change10m >= P.riverRiseCautionM) raise('주의', `수위 최근 10~30분 +${river.change10m.toFixed(2)}m`);
  }

  const rn = input.rain?.ok && Number.isFinite(input.rain.currentRainfall) && fresh(input.rain.observedAt, 120) ? input.rain : null;
  const rain = rn ? { now: round(rn.currentRainfall!, 1), next1h: Number.isFinite(rn.expectedRainfall1h) ? round(rn.expectedRainfall1h!, 1) : null, at: rn.observedAt ?? '' } : null;
  if (rain) {
    const peak = Math.max(rain.now, rain.next1h ?? 0);
    if (peak >= P.rainCautionMm) raise('주의', `시간당 ${peak}mm${rain.now >= P.rainCautionMm ? '' : ' 예보'}`);
  }

  const alertPlaces: ShelterContext['alertPlaces'] = [];
  for (const a of input.alerts ?? []) {
    const at = Date.parse(a.issuedAt);
    if (!Number.isFinite(at) || now - at > P.alertHours * 3600_000 || at - now > 10 * 60_000) continue;
    for (const p of a.places ?? []) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const d = kmBetween(point, { lat: p.lat!, lng: p.lng! });
      if (d <= P.alertPlaceKm) alertPlaces.push({ name: p.name, action: p.action, distanceKm: round(d, 1), at: a.issuedAt });
    }
  }
  alertPlaces.sort((x, y) => x.distanceKm - y.distanceKm);
  // 11-24 Codex 점검: 장소 조치가 단순 '주의'·'기타'여도 가까우면 '위험'이었다 → 통제·대피·범람만 단계를 올린다(나머지는 목록에만).
  const strongPlace = alertPlaces.find(p => ['통제·금지', '대피', '범람·침수'].includes(p.action));
  if (strongPlace) raise(strongPlace.distanceKm <= P.alertPlaceNearKm ? '위험' : '주의', `문자 속 ${strongPlace.name} ${strongPlace.action} ${strongPlace.distanceKm}km`);

  const near = (input.hazards ?? []).map(h => kmBetween(point, h)).filter(d => d <= P.reportKm).sort((a, b) => a - b);
  const reports = { count: near.length, nearestM: near.length ? Math.round(near[0] * 1000) : null };
  if (reports.count >= P.reportsForCaution) raise('주의', `근처 제보 ${reports.count}건`);

  const cams = input.cctv?.items ?? [];
  const cctv = { count: cams.length, nearest: cams[0]?.name ?? null, nearestKm: cams[0] ? round(cams[0].distanceKm, 1) : null, enabled: !!input.cctv?.enabled };

  const reasons = [...danger, ...caution];
  if (!river && !rain && tone === '평소') tone = '자료 부족';
  const line = tone === '자료 부족' ? '하천·강수 자료를 받지 못했습니다 · 전화로 확인'
    : tone === '평소' ? '주변 위험 신호 없음'
    : reasons.slice(0, 2).join(' · ');
  return { tone, line, reasons, river, rain, alertPlaces: alertPlaces.slice(0, 3), reports, cctv, checkedAt: new Date(now).toISOString() };
}

/** 관측소 수위 10분 변화. 서버가 관측소별로 최근 값을 기억해 둔다. */
export class RiverTrend {
  private seen = new Map<string, Array<{ at: number; level: number }>>();
  change10m(key: string, observedAt: string | undefined, level: number | undefined): number | null {
    const at = Date.parse(observedAt ?? '');
    if (!key || !Number.isFinite(at) || !Number.isFinite(level)) return null;
    const list = (this.seen.get(key) ?? []).filter(p => at - p.at <= 3 * 3600_000);
    if (!list.some(p => p.at === at)) list.push({ at, level: level! });
    list.sort((a, b) => a.at - b.at);
    this.seen.set(key, list.slice(-24));
    if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value!);
    const before = [...list].reverse().find(p => at - p.at >= 10 * 60_000 && at - p.at <= 30 * 60_000);
    return before ? round(level! - before.level, 2) : null;
  }
}
