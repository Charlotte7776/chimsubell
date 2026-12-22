// 11-01 공식 재난문자(행정안전부 DSSP-IF-00247) 화면 연결. 서버 officialAlerts.ts 가 받은 결과를
// 조회 위치의 시·군·구 대표 지점 기준으로 가져와 홈·관제에 보여준다. 위험지수에는 반영하지 않는다(riskCommunication.scoreScope).
import { nearestQueryRegion, queryRegion, queryRegions, regionAtReference, type NationalQueryRegion } from './nationalRegions';
import { nationalDisplayState } from './nationalFreshness';
import { OFFICIAL_ALERT_NOTICE } from './riskCommunication';
import { ALERT_POLICY, type OfficialMessage, type OfficialMessages } from '../server/officialAlerts';
import { cleanEasy } from './easyAlert';
import { floodRelated, isReleaseText, STRONG_FLOOD } from './alertRelevance';

// 11-24 사용자 지적: 도로살얼음 같은 문자도 "재난문자 1건"으로만 보여 침수 신호처럼 읽혔다.
// 공식 재난문자는 그대로 모두 보여 주되(안전 규칙), 침수 관련인지 아닌지를 제목과 문자마다 표시한다. 판정은 alertRelevance.floodRelated(시민 앱 1차 경보와 같은 기준).
export type AlertFloodTag = 'flood' | 'release' | 'other';
const RELEASE_TEXT = { test: isReleaseText };
// 확실한 침수 말. 이런 말이 있으면 AI가 '무관'이라 해도 안전 기능은 켠다(AI 오판으로 놓치지 않게).
type FloodInput = Pick<OfficialMessage, 'kind' | 'text'> & { aiFlood?: { related: boolean; reason: string } };
/* 11-24 규칙 + AI. 규칙이 먼저(문자가 뜨는 즉시), AI 결과는 몇 분 뒤 붙는다.
   표시·건수(tag): AI 결과가 있으면 AI를 따른다. 실측 53건에서 AI는 과거 침수 문자 20/20, 오늘 문자 33건 중 규칙 오판 3건
   (공습 대피 경보, 교통사고 터널 통제, 결빙 안내)을 모두 바로잡았다(11_본선준비/재난문자AI분류_20261124.md).
   안전 기능(safety: 지도 핀·CCTV 순찰·묶음 분석·요약·대피소 카드): 11-24 Codex 점검 반영 — 표시와 같은 판정을 쓴다(웹·앱 통일).
   예외: '대피'·'통제' 같은 약한 말만 있는 문자(공습·교통사고)는 AI를 따르고, 침수·범람·호우처럼 확실한 말이 있으면 AI가 '무관'이어도 켠다. */
export function alertFloodInfo(m: FloodInput): { tag: AlertFloodTag; by: 'rule' | 'ai'; safety: boolean; aiDisagree?: boolean; aiReason?: string } {
  if (RELEASE_TEXT.test(m.text)) return { tag: 'release', by: 'rule', safety: false };
  const rule = !!floodRelated({ kind: m.kind ?? '', text: m.text }), ai = m.aiFlood;
  if (!ai) return { tag: rule ? 'flood' : 'other', by: 'rule', safety: rule };
  const strong = rule && STRONG_FLOOD.test(m.text);
  return { tag: ai.related ? 'flood' : 'other', by: 'ai', safety: ai.related || strong, aiReason: ai.reason, ...(rule !== ai.related ? { aiDisagree: true } : {}) };
}
export function alertFloodTag(m: FloodInput): AlertFloodTag { return alertFloodInfo(m).tag; }
export const floodAlertsOnly = <T extends FloodInput>(items: ReadonlyArray<T>) => items.filter(m => alertFloodInfo(m).safety);

// 서버는 기관 자료를 15분마다 받는다. 화면은 1분마다 서버에 묻고, 수신 후 20분이 지나면 "오래됨"으로 내린다.
export const ALERT_FEED_CLIENT_TTL_MS = ALERT_POLICY.staleMs;
export const ALERT_FEED_POLL_MS = 60000;
export const ALERT_FEED_MAX_ITEMS = 5;
export const ALERT_PRIORITY = OFFICIAL_ALERT_NOTICE.priority;

/* 조회 위치 → 재난문자 조회 지역. 동 단위 대표 지점이어도 같은 시·군·구의 대표 지점으로 올린다(시 전체 문자를 받기 위해). */
export function alertRegionFor(point: { lat: number; lng: number } | undefined, maxKm = 40): NationalQueryRegion | undefined {
  if (!point) return undefined;
  const near = regionAtReference(point) ?? nearestQueryRegion(point, maxKm)?.region;
  if (!near) return undefined;
  if (!near.district) return near;
  return queryRegions.find(r => r.province === near.province && r.district === near.district && !r.town) ?? near;
}

export interface AlertFeedResponse { region: { code: string; name: string }; checkedAt: string; alerts: OfficialMessages }
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = 8000): v is string => typeof v === 'string' && v.length <= max;
const time = (v: unknown) => text(v, 50) && Number.isFinite(Date.parse(v));
const optionalTime = (v: unknown) => v === undefined || v === null || time(v);
const states = ['unlinked', 'error', 'partial', 'received', 'stale'];
export function parseAlertFeed(value: unknown, code: string): AlertFeedResponse {
  const region = queryRegion(code);
  if (!region || !record(value) || !record(value.region) || value.region.code !== code || value.region.name !== region.name || !time(value.checkedAt)) throw Error('ALERT_FEED_INVALID');
  const a = value.alerts;
  if (!record(a) || !states.includes(a.state) || !text(a.message) || !optionalTime(a.fetchedAt) || !Array.isArray(a.items) || a.items.length > 1000) throw Error('ALERT_FEED_INVALID');
  if (a.code !== undefined && !(text(a.code, 80) && /^[A-Z0-9_]+$/.test(a.code))) throw Error('ALERT_FEED_INVALID');
  for (const k of ['totalCount', 'unmatchedCount']) if (a[k] !== undefined && !(Number.isSafeInteger(a[k]) && a[k] >= 0)) throw Error('ALERT_FEED_INVALID');
  const ids = new Set<string>();
  for (const m of a.items) {
    if (!record(m) || !text(m.id, 200) || !m.id || ids.has(m.id) || !time(m.issuedAt) || !text(m.text) || !m.text.trim() || !Array.isArray(m.regions) || !m.regions.every((r: unknown) => text(r, 200)) || !text(m.step, 100) || !text(m.kind, 100)) throw Error('ALERT_FEED_INVALID');
    ids.add(m.id);
    m.places = alertPlacesOf(m.places);
    // 11-23 쉬운 말·영어: 화면에서도 같은 검사를 다시 한다(서버 저장분이 예전 규칙이어도 뜻이 바뀐 문장은 보여 주지 않는다).
    m.easy = cleanEasy(m.text, m.easy ? { easy: m.easy.ko, english: m.easy.en, act: m.easy.act } : null) ?? undefined;
    // 11-24 AI 침수 관련 판단(형식이 틀리면 버림).
    m.aiFlood = record(m.aiFlood) && typeof m.aiFlood.related === 'boolean' ? { related: m.aiFlood.related, reason: text(m.aiFlood.reason, 60) ? m.aiFlood.reason : '' } : undefined;
  }
  return value as AlertFeedResponse;
}

// 11-11 AI 재난문자 해석 결과(서버가 붙임). 형식이 틀린 항목은 버리고, 좌표는 국내 범위만 받는다. 참고 표시 전용.
export type AlertPlaceView = { name: string; kind: string; action: string; quote: string; lat?: number; lng?: number; matched?: string };
export function alertPlacesOf(value: unknown): AlertPlaceView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter(record).filter(p => text(p.name, 60) && p.name.trim().length >= 2 && text(p.kind, 20) && text(p.action, 20) && text(p.quote ?? '', 120)).map(p => {
    const lat = Number(p.lat), lng = Number(p.lng), located = Number.isFinite(lat) && Number.isFinite(lng) && lat > 32 && lat < 39.5 && lng > 124 && lng < 132;
    return { name: p.name, kind: p.kind, action: p.action, quote: p.quote ?? '', ...(located ? { lat, lng } : {}), ...(text(p.matched, 80) ? { matched: p.matched } : {}) };
  }).filter(p => p.kind !== '행정구역').slice(0, 10);
  return out.length ? out : undefined;
}
export type AlertReferencePin = AlertPlaceView & { lat: number; lng: number; issuedAt: string };
/* 최근 24시간 문자에서 좌표가 확인된 장소만 지도 참고 핀으로. 같은 이름은 최신 문자 하나만. */
export function alertReferencePins(items: ReadonlyArray<OfficialMessage>): AlertReferencePin[] {
  const seen = new Set<string>(), pins: AlertReferencePin[] = [];
  for (const m of [...items].sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt))) for (const p of m.places ?? []) {
    if (p.lat === undefined || p.lng === undefined || seen.has(p.name)) continue; seen.add(p.name); pins.push({ ...p, lat: p.lat, lng: p.lng, issuedAt: m.issuedAt });
  }
  return pins.slice(0, 30);
}

export type AlertFeedPhase = 'unlinked' | 'synthetic' | 'offline' | 'loading' | 'error' | 'stale' | 'received' | 'partial';
export interface AlertFeedView {
  phase: AlertFeedPhase;
  /* data-alert-state 값. 미연계·시연·오프라인·조회 중은 모두 'unlinked'(연계 확인 안 됨)로 둔다. */
  state: 'unlinked' | 'error' | 'received' | 'stale' | 'partial';
  label: string; title: string; detail: string; priority: string;
  /* 11-24 침수 관련 문자 수(alertFloodTag). 받지 못했으면 없음. */
  floodCount?: number;
  items: OfficialMessage[]; pins: AlertReferencePin[]; count: number;
  /* 11-19 2단계 판단용: 화면 표시 제한(5건) 전의 지역 일치 문자 전체. 수신 상태가 오래됨이면 비운다. */
  allItems?: OfficialMessage[]; regionName?: string; fetchedAt?: string; unmatchedCount?: number; totalCount?: number; code?: string;
}
const LABELS: Record<AlertFeedPhase, string> = { unlinked: '미연계', synthetic: '시연 중 조회 안 함', offline: '오프라인', loading: '조회 중', error: '수신 실패', stale: '오래됨', received: '정상 수신', partial: '일부 수신' };
export function alertFeedView({ result, regionName, loading = false, failed = false, synthetic = false, offline = false, now = Date.now() }: {
  result?: OfficialMessages | null; regionName?: string; loading?: boolean; failed?: boolean; synthetic?: boolean; offline?: boolean; now?: number;
}): AlertFeedView {
  const base = { priority: ALERT_PRIORITY, items: [] as OfficialMessage[], pins: [] as AlertReferencePin[], count: 0, regionName };
  const make = (phase: AlertFeedPhase, state: AlertFeedView['state'], title: string, detail: string, extra: Partial<AlertFeedView> = {}): AlertFeedView => ({ phase, state, label: LABELS[phase], title, detail, ...base, ...extra });
  if (synthetic) return make('synthetic', 'unlinked', '공식 재난문자 · 시연 중 조회 안 함', '합성 시연 중에는 실제 재난문자를 조회·표시하지 않습니다. 발령 여부를 확인할 수 없습니다.');
  if (offline) return make('offline', 'unlinked', '공식 재난문자 · 오프라인', '연결이 끊겨 재난문자를 확인할 수 없습니다. 발령 여부 미확인.');
  if (!result) {
    if (loading) return make('loading', 'unlinked', '공식 재난문자 · 조회 중', '행정안전부 긴급재난문자를 조회하고 있습니다. 아직 수신 완료가 아닙니다.');
    if (failed) return make('error', 'error', '공식 재난문자 · 수신 실패', '재난문자 조회에 실패했습니다. 발령 여부 미확인.');
    return make('unlinked', 'unlinked', OFFICIAL_ALERT_NOTICE.title, OFFICIAL_ALERT_NOTICE.detail);
  }
  if (result.state === 'unlinked') return make('unlinked', 'unlinked', OFFICIAL_ALERT_NOTICE.title, OFFICIAL_ALERT_NOTICE.detail, { code: result.code });
  if (result.state === 'error') return make('error', 'error', '공식 재난문자 · 수신 실패', result.message, { code: result.code });
  const shown = nationalDisplayState(result.state, result.fetchedAt, ALERT_FEED_CLIENT_TTL_MS, now) as 'received' | 'partial' | 'stale';
  const items = [...result.items].filter(m => Number.isFinite(Date.parse(m.issuedAt))).sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  const count = items.length, where = regionName ? `${regionName} ` : '';
  // 11-24 점검: 수신이 오래됐으면 예전 문자 장소 핀을 지도에 남기지 않는다.
  const extra = { items: items.slice(0, ALERT_FEED_MAX_ITEMS), pins: shown === 'stale' ? [] : alertReferencePins(floodAlertsOnly(items)), count, fetchedAt: result.fetchedAt, unmatchedCount: result.unmatchedCount, totalCount: result.totalCount };
  if (shown === 'stale') return make('stale', 'stale', '공식 재난문자 · 수신 기록 오래됨', result.code ? result.message : `새 수신이 ${ALERT_FEED_CLIENT_TTL_MS / 60000}분 넘게 없습니다. 현재 발령 여부를 판단하지 않습니다.`, { ...extra, code: result.code });
  Object.assign(extra, { allItems: items });
  const floodCount = items.filter(m => alertFloodTag(m) === 'flood').length;
  Object.assign(extra, { floodCount });
  const headline = count ? `최근 24시간 ${where}${count}건 · ${floodCount ? `침수 관련 ${floodCount}건` : '침수 관련 없음(다른 재난 안내)'}` : `최근 24시간 ${where}해당 문자 없음 · 안전 뜻 아님`;
  if (shown === 'partial') return make('partial', 'partial', `공식 재난문자 · 일부 수신 · ${headline}`, result.message, extra);
  return make('received', 'received', `공식 재난문자 · ${headline}`, result.message, extra);
}

export function alertTimeLabel(iso: string, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '시각 미확인';
  const clock = new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
  const min = Math.max(0, Math.round((now - t) / 60000));
  return `${clock} · ${min < 1 ? '방금' : min < 60 ? `${min}분 전` : `${Math.floor(min / 60)}시간 전`}`;
}
