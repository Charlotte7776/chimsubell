// 11-23 관제 "AI 상황 요약": 지역 화면에 흩어진 근거(강수·예보·하천·침수 예상 구역·재난문자·제보 묶음·대피소)를
// 담당자가 한눈에 볼 3줄로 정리한다. 멘토 조언(AI는 판단 근거를 설명하는 역할). 위험 단계는 규칙 보조지수가 정하고 AI는 설명만 한다.
import type { AIRiskAnalysis } from '../types';

export type SituationFacts = {
  region: string; synthetic: boolean;
  level: string; score: number | null;
  rainNow: number | null; forecast1h: number | null;
  river: { level: number | null; status?: string; station?: string } | null;
  floodZone: { depthLabel: string; raised: boolean } | null;
  alerts: string[];      // 최근 재난문자(짧게, 최대 3건)
  alertCount?: number;   // 11-24 Codex 점검: 요약에 넣은 3건이 아니라 전체 건수
  clusters: string[];    // 관제 묶음 분석 한 줄(최대 3건)
  shelters: { total: number; closedOrFlooded: number };
  cctv?: string;         // 11-23 CCTV 자동 순찰 한 줄(AI 판독 제안)
  alertsUnknown?: boolean; // 12-07 Codex 재점검: 재난문자 수신이 오래됐거나 실패 → '없음'이 아니라 '확인 못 함'
  forecastActual?: boolean; // 11-29 실제 사례 재현: forecast1h가 예보가 아니라 그다음 1시간에 실제로 내린 비(사후 관측)
};
export type SituationBrief = { lines: string[]; check: string; source: 'ai' | 'rule' };
export const SITUATION_LIMITS = { alerts: 3, clusters: 3, text: 90, lineLength: 60, lines: 3 } as const;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const short = (s: unknown, n: number = SITUATION_LIMITS.text) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** 길이로 자른 뒤 끝에 남은 구분점·쉼표를 지운다. */
const tidyCut = (s: string, n: number) => s.slice(0, n).replace(/[\s·,(]+$/, '');

/** 내부 수위 단계 이름을 화면과 같은 말로. '안전'은 내부 구간 이름일 뿐이라 AI가 "안전하다"로 옮기지 않게 바꾼다(11-23 운영 확인). */
export function riverWords(status: string) { return status === '안전' ? '관심 기준 미만' : status === '위험' ? '심각' : short(status, 20); }
/** 화면 자료 → 요약 입력. 좌표·개인정보는 넣지 않는다. */
export function situationFacts(input: {
  region: string; synthetic: boolean; risk: AIRiskAnalysis;
  weather: { currentRainfall?: number | null; expectedRainfall1h?: number | null; riverLevel?: number | null; riverLevelStatus?: string };
  riverStation?: string; alerts?: ReadonlyArray<{ text: string }>; clusters?: ReadonlyArray<string>;
  shelters?: ReadonlyArray<{ operation?: string; status?: string }>;
  cctv?: string | null;
  forecastActual?: boolean;
  alertsUnknown?: boolean;
}): SituationFacts {
  const shelters = input.shelters ?? [];
  return {
    region: short(input.region, 40), synthetic: input.synthetic,
    level: input.risk.level ?? '판단 보류', score: num(input.risk.score),
    rainNow: num(input.weather.currentRainfall), forecast1h: num(input.weather.expectedRainfall1h),
    river: num(input.weather.riverLevel) === null && !input.riverStation ? null : { level: num(input.weather.riverLevel), status: input.weather.riverLevelStatus ? riverWords(input.weather.riverLevelStatus) : undefined, station: input.riverStation ? short(input.riverStation, 30) : undefined },
    floodZone: input.risk.floodZone ? { depthLabel: short(input.risk.floodZone.depthLabel, 20), raised: !!input.risk.floodZone.raised } : null,
    alerts: (input.alerts ?? []).slice(0, SITUATION_LIMITS.alerts).map(a => short(a.text)),
    alertCount: (input.alerts ?? []).length,
    clusters: (input.clusters ?? []).slice(0, SITUATION_LIMITS.clusters).map(c => short(c, 70)),
    shelters: { total: shelters.length, closedOrFlooded: shelters.filter(s => /폐쇄|마감|침수/.test(String(s.operation ?? '') + String(s.status ?? ''))).length },
    ...(input.cctv ? { cctv: short(input.cctv, 80) } : {}),
    ...(input.forecastActual ? { forecastActual: true } : {}),
    ...(input.alertsUnknown ? { alertsUnknown: true } : {}),
  };
}

/** 서버로 받은 값을 다시 다듬는다(길이·개수 제한, 이상한 값 제거). */
export function cleanFacts(raw: unknown): SituationFacts | null {
  const o = raw as Record<string, any>; if (!o || typeof o !== 'object' || typeof o.region !== 'string') return null;
  const arr = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, n).map(x => short(x, len)) : []);
  const river = o.river && typeof o.river === 'object' ? { level: num(o.river.level), status: o.river.status ? riverWords(String(o.river.status)) : undefined, station: o.river.station ? short(o.river.station, 30) : undefined } : null;
  return {
    region: short(o.region, 40), synthetic: !!o.synthetic, level: short(o.level, 10) || '판단 보류', score: num(o.score),
    rainNow: num(o.rainNow), forecast1h: num(o.forecast1h), river,
    floodZone: o.floodZone && typeof o.floodZone === 'object' ? { depthLabel: short(o.floodZone.depthLabel, 20), raised: !!o.floodZone.raised } : null,
    alerts: arr(o.alerts, SITUATION_LIMITS.alerts, SITUATION_LIMITS.text), clusters: arr(o.clusters, SITUATION_LIMITS.clusters, 70),
    ...(num(o.alertCount) !== null ? { alertCount: Math.max(0, Math.min(999, Math.round(num(o.alertCount)!))) } : {}),
    shelters: { total: Math.max(0, Math.min(999, Math.round(num(o.shelters?.total) ?? 0))), closedOrFlooded: Math.max(0, Math.min(999, Math.round(num(o.shelters?.closedOrFlooded) ?? 0))) },
    ...(typeof o.cctv === 'string' && o.cctv.trim() ? { cctv: short(o.cctv, 80) } : {}),
    ...(o.forecastActual === true ? { forecastActual: true } : {}),
    ...(o.alertsUnknown === true ? { alertsUnknown: true } : {}),
  };
}

/** AI가 없을 때·실패할 때 쓰는 규칙 요약. 입력에 있는 사실만 쓴다. */
export function ruleBrief(f: SituationFacts): SituationBrief {
  const weather = [f.rainNow !== null ? `지금 비 ${f.rainNow}mm/h` : '강수 관측 없음', f.forecast1h !== null ? (f.forecastActual ? `다음 1시간 실제 ${f.forecast1h}mm(사후 관측)` : `다음 1시간 ${f.forecast1h}mm 예보`) : ''].filter(Boolean).join(' · ');
  const river = f.river?.level !== null && f.river?.level !== undefined ? `${f.river.station ?? '인근 하천'} 수위 ${f.river.level}m${f.river.status ? `(${f.river.status})` : ''}` : '';
  const lines = [
    `${f.region} 보조지수 ${f.level}${f.score !== null ? ` ${f.score}점` : ''} · ${weather}`,
    [river, f.floodZone ? `침수 예상 구역 안(${f.floodZone.depthLabel})${f.floodZone.raised ? ' · 그래서 한 단계 올림' : ''}` : ''].filter(Boolean).join(' · ') || '하천·침수 예상 구역 추가 신호 없음',
    f.alerts.length || f.clusters.length || f.cctv ? [f.alerts.length ? `침수 관련 재난문자 ${Math.max(f.alertCount ?? 0, f.alerts.length)}건` : f.alertsUnknown ? '재난문자 수신 확인 안 됨' : '', f.clusters.length ? `제보 몰린 곳 ${f.clusters.length}곳` : '', f.cctv ?? ''].filter(Boolean).join(' · ') : f.alertsUnknown ? '재난문자 수신 확인 안 됨 · 제보 묶음 없음' : '해당 재난문자·제보 묶음 없음(안전 뜻 아님)',
  ].map(s => tidyCut(s, SITUATION_LIMITS.lineLength));
  const check = f.clusters[0] ? `제보 몰린 곳 현장 확인: ${f.clusters[0]}` : f.shelters.closedOrFlooded ? `대피소 ${f.shelters.closedOrFlooded}곳 폐쇄·침수 표시 확인` : f.floodZone ? '침수 예상 구역 안 저지대·지하 공간 확인' : '공식 재난문자·통제 상황 계속 확인';
  return { lines, check: tidyCut(check, SITUATION_LIMITS.lineLength), source: 'rule' };
}

/** AI 답 검사: 줄 수·길이 제한, 판정·지시 말투는 걸러 규칙 요약으로 대체. */
const VERDICT = /(안전합니다|안전하다|안전 상태|안전함|안전한|사용 가능|이용 가능|대피하십시오|대피하세요|대피 명령|위험합니다|침수될 것|예측됩니다)/;
export function cleanBrief(raw: unknown, facts: SituationFacts): SituationBrief {
  const o = raw as { lines?: unknown; check?: unknown };
  const lines = Array.isArray(o?.lines) ? o.lines.filter((x): x is string => typeof x === 'string').map(x => short(x, SITUATION_LIMITS.lineLength)).filter(x => x.length >= 4).slice(0, SITUATION_LIMITS.lines) : [];
  const check = typeof o?.check === 'string' ? short(o.check, SITUATION_LIMITS.lineLength) : '';
  if (lines.length < 2 || !check || [...lines, check].some(x => VERDICT.test(x))) return ruleBrief(facts);
  return { lines, check, source: 'ai' };
}
