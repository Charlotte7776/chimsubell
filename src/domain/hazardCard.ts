// 11-24 위험지도 카드 다양화(사용자 요청 시안 1~4):
// 1) 출처별: 경찰청 공식 통제 / 시민 제보(운영자 검토) / 관제 담당자 확인 / 재난문자 속 장소 / 시연
// 2) 심각도: 통행 금지(진한 빨강) / 일부 통제(주황) / 주의(노랑) / 침수 무관(회색)
// 3) 시간: 발생·갱신 "N분 전", 종료 예정 "HH:MM까지"(원자료에 있을 때만)
// 4) 재난문자 속 장소(AI 해석·좌표 확인분)도 같은 목록에 카드로
import type { RiskZone } from '../types';
import { hazardBrief, type HazardCause } from './hazardBrief';
import { nonWeatherClosure, observationTime } from './risk';

export type HazardSource = 'official' | 'citizen' | 'operator' | 'alert' | 'demo' | 'past';
export type HazardSeverity = 'block' | 'partial' | 'caution' | 'info';
export interface HazardCard {
  id: string; lat: number; lng: number;
  source: HazardSource; sourceLabel: string;
  severity: HazardSeverity; severityLabel: string;
  cause: HazardCause; flood: boolean;
  title: string; effect: string; where?: string;
  timeText?: string; raw?: string;
}
export type AlertPlacePin = { name: string; kind: string; action: string; quote: string; lat: number; lng: number; issuedAt: string };

export const SOURCE_LABEL: Record<HazardSource, string> = { official: '경찰청 공식', citizen: '시민 제보 · 검토됨', operator: '관제 담당자 확인', alert: '재난문자', demo: '시연 자료', past: '과거 기록' };
export const SEVERITY_LABEL: Record<HazardSeverity, string> = { block: '통행 금지', partial: '일부 통제', caution: '주의', info: '침수 무관' };

const kstClock = (t: number) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
export function timeText(observedAt?: string, expiresAt?: string, now = Date.now(), verb = '발생'): string | undefined {
  const parts: string[] = [];
  const at = observationTime(observedAt);
  if (Number.isFinite(at) && at <= now + 300_000) {
    const min = Math.max(0, Math.round((now - at) / 60000));
    // 11-24 운영 확인: 장기 공사는 시작일이 2년 전이라 "759일 전 발생"으로 보였다 → 2일 넘으면 시작 날짜로.
    const k = new Date(at + 9 * 3600_000);
    // '어제'는 달력 기준(KST)으로만.
    const day = (t: number) => Math.floor((t + 9 * 3600_000) / 86400_000), yesterday = day(now) - day(at) === 1;
    parts.push(min < 1 ? `방금 ${verb}` : min < 60 ? `${min}분 전 ${verb}` : min < 24 * 60 ? `${Math.floor(min / 60)}시간 전 ${verb}` : yesterday ? `어제 ${kstClock(at)} ${verb}` : `${k.getUTCFullYear()}.${k.getUTCMonth() + 1}.${k.getUTCDate()}부터`);
  }
  const end = Date.parse(expiresAt ?? '');
  if (Number.isFinite(end) && end > now && end - now < 7 * 86400_000) {
    const sameDay = new Date(end + 9 * 3600_000).toISOString().slice(0, 10) === new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
    parts.push(sameDay ? `${kstClock(end)}까지` : `${new Date(end + 9 * 3600_000).getUTCMonth() + 1}/${new Date(end + 9 * 3600_000).getUTCDate()} ${kstClock(end)}까지`);
  }
  return parts.length ? parts.join(' · ') : undefined;
}

// 과거 사건 재현: 지금 기준 "N일 전"이 아니라 당시 기록 시각.
function pastTime(observedAt?: string) {
  const t = observationTime(observedAt); if (!Number.isFinite(t)) return undefined;
  const k = new Date(t + 9 * 3600_000);
  return `기록 ${k.getUTCFullYear()}.${k.getUTCMonth() + 1}.${k.getUTCDate()} ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
}
function sourceOf(z: RiskZone & { source?: string }, synthetic: boolean): HazardSource {
  if (/과거 사건/.test(z.source ?? '')) return 'past';
  if (synthetic || /시연|가상/.test(z.source ?? '')) return 'demo';
  if (z.id.startsWith('confirmed:')) return 'operator';
  if (z.id.startsWith('citizen:') || /시민 제보/.test(z.source ?? '')) return 'citizen';
  return 'official';
}

function severityOf(flood: boolean, effect: string, z: Pick<RiskZone, 'type' | 'severity'>, source: HazardSource): HazardSeverity {
  if (!flood) return 'info';
  if (source === 'citizen') return 'caution';           // 시민 제보는 공식 통제가 아니므로 '주의'까지만
  if (/전면|금지|도로 침수/.test(effect) || (z.type === '침수' && z.severity !== 'warning')) return 'block';
  if (/차로|부분/.test(effect) || effect === '통제') return 'partial';
  return 'caution';
}

export function zoneCard(z: RiskZone, { synthetic = false, now = Date.now() } = {}): HazardCard {
  const source = sourceOf(z, synthetic);
  // 시민 제보·담당자 확인 구간은 설명이 안내 문구라 이름(요약)에서 원인·정도를 읽는다.
  // 시민 제보 설명은 고정 안내 문구("…공식 통제 추가 확인 필요")라 '통제'로 읽히지 않게 이름만, 담당자 확인은 설명 앞부분(확인 내용)을 쓴다.
  const textZone = source === 'citizen' ? { ...z, description: z.name } : source === 'operator' ? { ...z, description: z.description.split(' · ')[0] || z.name } : z;
  const b = hazardBrief(textZone);
  const works = nonWeatherClosure(z);
  const flood = !works;
  const severity = severityOf(flood, b.effect, z, source);
  const effect = source === 'citizen' ? '공식 통제 아님 · 현장 확인 필요' : b.effect;
  return { id: z.id, lat: z.lat, lng: z.lng, source, sourceLabel: SOURCE_LABEL[source], severity, severityLabel: SEVERITY_LABEL[severity],
    cause: b.cause, flood, title: source === 'operator' ? (z.description.split(' · ')[0] || z.name) : z.name, effect, where: b.where,
    timeText: source === 'past' ? pastTime(z.observedAt) : timeText(z.observedAt, z.expiresAt, now, source === 'citizen' ? '제보' : source === 'operator' ? '확인' : '발생'), raw: z.description };
}

const ALERT_SEVERITY: Record<string, HazardSeverity> = { '통제·금지': 'block', '범람·침수': 'block', 대피: 'block', 주의: 'caution' };
const ALERT_EFFECT: Record<string, string> = { '통제·금지': '통제·출입 금지', '범람·침수': '범람·침수', 대피: '대피 안내', 주의: '주의' };
export function alertPlaceCard(p: AlertPlacePin, now = Date.now()): HazardCard {
  const severity = ALERT_SEVERITY[p.action] ?? 'caution';
  const cause: HazardCause = p.action === '범람·침수' ? '침수' : p.action === '대피' ? '대피' : /지하차도/.test(p.kind + p.name) ? '지하차도' : '통제';
  return { id: 'alert:' + p.name + ':' + p.issuedAt, lat: p.lat, lng: p.lng, source: 'alert', sourceLabel: SOURCE_LABEL.alert,
    severity, severityLabel: p.action === '대피' ? '대피 안내' : SEVERITY_LABEL[severity], cause, flood: true,
    title: p.name, effect: ALERT_EFFECT[p.action] ?? p.action, where: p.kind && p.kind !== '기타' ? p.kind : undefined,
    timeText: timeText(p.issuedAt, undefined, now, '문자'), raw: p.quote ? `원문: "${p.quote}" · AI가 문자에서 뽑은 장소(참고)` : undefined };
}

const RANK: Record<HazardSeverity, number> = { block: 0, partial: 1, caution: 2, info: 3 };
const SOURCE_RANK: Record<HazardSource, number> = { operator: 0, official: 1, past: 1, alert: 2, citizen: 3, demo: 4 };
/* 카드 순서: 담당자 확인을 맨 앞, 그다음 심각도(통행 금지 → 일부 → 주의 → 침수 무관), 같은 단계면 출처 신뢰도 순. */
export function hazardCards(zones: RiskZone[], alertPins: AlertPlacePin[] = [], opts: { synthetic?: boolean; now?: number } = {}): HazardCard[] {
  const cards = [...zones.map(z => zoneCard(z, opts)), ...(opts.synthetic ? [] : alertPins.map(p => alertPlaceCard(p, opts.now)))];
  return cards.sort((a, b) => Number(b.source === 'operator') - Number(a.source === 'operator') || RANK[a.severity] - RANK[b.severity] || SOURCE_RANK[a.source] - SOURCE_RANK[b.source]);
}
