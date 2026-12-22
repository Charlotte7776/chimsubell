// 2026-11-19 2단계 위험 판단(본선 멘토링 반영).
// 1차: 조회 위치(앱 위치 → 시·군·구)로 온 재난문자 중 "침수 관련 + 최근 12시간" 문자가 있으면 1차 경보.
// 2차: 같은 위치의 규칙 보조지수(강수·예보·하천·도로 통제, risk.ts)로 '위험' / '주의'를 나눈다.
//      문자 속 통제·대피·범람 장소(AI 해석 좌표)가 조회 위치에서 2km 안이면 2차 없이 '위험'.
// 원칙: 공식 문자를 덮어쓰지 않는다(주의여도 원문을 함께 보여 줌). 자료가 없을 때 '괜찮다'고 하지 않는다.
// 기준값 근거: 12시간 = 기상청 호우특보 12시간 누적 기준·거제 사례(경보 약 11시간 뒤 침수)·관제 자동 종료 12시간.
//             2km = 거제 2026-08 문자 장소 17곳 시험(11_본선준비/재난문자해석_평가/거리기준_시험_2026-11-19.md).
import type { AIRiskAnalysis } from '../types';
import type { OfficialMessage } from '../server/officialAlerts';

export const ALERT_RELEVANCE_POLICY = {
  windowHours: 12,
  nearKm: 2,
  /* 재해 구분(DST_SE_NM)이 이 값이면 침수 관련으로 본다. 산사태는 집중호우로 함께 발령돼 포함. */
  kinds: ['호우', '홍수', '태풍', '침수', '산사태', '해일'],
  /* 재해 구분이 '기타'여도 본문에 이 말이 있으면 침수 관련으로 본다. */
  keywords: ['호우', '집중호우', '폭우', '침수', '범람', '하천', '홍수', '대피', '통제', '통행제한', '지하차도', '하상도로', '방류', '산사태', '저지대'],
  /* 이 말만 있고 위 핵심어가 없으면 제외(물놀이·폭염 안내 등). */
  excludes: ['물놀이', '폭염', '무더위', '가뭄', '실종', '감염'],
  /* 이 장소 조치는 가까우면 바로 위험. '주의'는 제외. */
  nearActions: ['대피', '통제·금지', '범람·침수'],
} as const;

const RELEASE_RAW = /(호우|홍수|태풍)[^.。\n]{0,8}(특보|경보|주의보)?[^.。\n]{0,6}해제/;
// 11-24 Codex 점검: "호우특보 해제 시까지 통제", "호우경보 해제되었으나 범람으로 즉시 대피"를 해제로 보아 경보에서 뺐다.
// 조건문(해제 시·때·전까지)과 '해제됐으나/해제되었지만'처럼 위험이 남은 문장은 해제가 아니다.
export function isReleaseText(t: string): boolean {
  if (!RELEASE_RAW.test(t)) return false;
  if (/해제\s*(될\s*)?(시|때|전)\s*까지|해제될\s*때까지/.test(t)) return false;
  if (/해제(되었|됐|하였|했)(으나|지만|더라도)/.test(t)) return false;
  return true;
}
const RELEASE = { test: isReleaseText };

export type AlertMatch = {
  message: OfficialMessage;
  /* 화면에 보여 줄 "나에게 해당하는 이유" 조각들 */
  reasons: string[];
  near?: { name: string; action: string; km: number };
};

export type AlertCheck =
  | { state: 'none'; matches: []; released?: OfficialMessage }
  /* brief: 신호등 카드에 들어갈 한 줄 근거. why: "왜 그런가요?"를 펼치면 보이는 자세한 근거. */
  | { state: 'triggered'; level: '위험' | '주의'; matches: AlertMatch[]; why: string[]; action: string; brief: string; uncertain: boolean };

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* 침수 관련 문자인가. 근거 문구(종류 또는 핵심어)를 함께 돌려준다. */
// 11-24 AI '침수 무관' 판정의 공통 규칙(시민 1차 경보·사건 접수·지도 핀·순찰이 모두 같은 판정을 쓴다).
// 확실한 침수 말이 있고 규칙도 관련으로 본 문자는 AI가 '무관'이라 해도 버리지 않는다(AI 오판으로 놓치지 않게).
export const STRONG_FLOOD = /침수|범람|월류|홍수|호우|하천\s?(수위|범람)|제방|방류/;
export function aiDismissed(m: Pick<OfficialMessage, 'kind' | 'text'> & { aiFlood?: { related: boolean } }): boolean {
  if (!m.aiFlood || m.aiFlood.related) return false;
  return !(floodRelated(m) && STRONG_FLOOD.test(m.text));
}
export function floodRelated(m: Pick<OfficialMessage, 'kind' | 'text'>): string | null {
  const P = ALERT_RELEVANCE_POLICY;
  if (RELEASE.test(m.text)) return null;
  if ((P.kinds as readonly string[]).includes(m.kind.trim())) return m.kind.trim();
  const hit = P.keywords.find(k => m.text.includes(k));
  if (!hit) return null;
  if (P.excludes.some(x => m.text.includes(x)) && !['대피', '침수', '범람', '통제', '호우'].some(k => m.text.includes(k))) return null;
  return `'${hit}' 언급`;
}

function hoursAgo(iso: string, now: number) {
  const h = (now - Date.parse(iso)) / 3600000;
  return h < 1 ? `${Math.max(0, Math.round(h * 60))}분 전` : `${Math.floor(h)}시간 전`;
}

/* 1차: 조회 지역으로 온 문자(서버가 지역 일치로 거른 목록) 중 해당 문자와 이유. */
export function relevantAlerts(items: ReadonlyArray<OfficialMessage>, point: { lat: number; lng: number } | undefined, regionName: string | undefined, now = Date.now()): { matches: AlertMatch[]; released?: OfficialMessage } {
  const P = ALERT_RELEVANCE_POLICY, since = now - P.windowHours * 3600000;
  const recent = [...items].filter(m => { const t = Date.parse(m.issuedAt); return Number.isFinite(t) && t >= since && t <= now + 5 * 60000; })
    .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  // 가장 최근의 호우·홍수 특보 해제 문자보다 앞선 문자는 1차에서 뺀다(해제 뒤 새 통제 문자는 다시 해당).
  const release = recent.find(m => RELEASE.test(m.text));
  // 11-23 Codex 지적: 특보 해제가 장소별 도로 통제·대피 지시까지 지우면 안 된다 → 그런 문자는 해제 앞이어도 남긴다(24시간 창 안에서).
  const placeOrder = (m: OfficialMessage) => !RELEASE.test(m.text) && (/(통제|대피|진입 ?금지|출입 ?금지|차단)/.test(m.text) || (m.places ?? []).some(p => (P.nearActions as readonly string[]).includes(p.action)));
  const after = release ? recent.filter(m => Date.parse(m.issuedAt) > Date.parse(release.issuedAt) || placeOrder(m)) : recent;
  const matches: AlertMatch[] = [];
  for (const m of after) {
    // 11-24 점검: '대피'·'통제' 핵심어가 공습 경보·교통사고 통제 문자에도 걸려 신호등·알림이 울릴 수 있었다.
    // AI 판단이 붙은 문자는 AI가 '침수 무관'이면 1차 경보에서 뺀다(AI가 없으면 규칙 그대로).
    // 11-24 Codex 상의: 지도 핀·순찰(alertFloodInfo)과 같은 예외 — 침수·범람·호우 같은 확실한 말이 있으면 AI가 '무관'이어도 남긴다.
    if (aiDismissed(m)) continue;
    const why = floodRelated(m) ?? (m.aiFlood?.related ? `AI 판단 · ${m.aiFlood.reason || '침수 관련'}` : null);
    if (!why) continue;
    const reasons = [`${regionName ? regionName + ' ' : ''}수신`, why, hoursAgo(m.issuedAt, now)];
    let near: AlertMatch['near'];
    if (point) for (const p of m.places ?? []) {
      if (p.lat === undefined || p.lng === undefined || !(P.nearActions as readonly string[]).includes(p.action)) continue;
      const km = kmBetween(point, { lat: p.lat, lng: p.lng });
      if (km <= P.nearKm && (!near || km < near.km)) near = { name: p.name, action: p.action, km: Math.round(km * 10) / 10 };
    }
    if (near) reasons.push(`${near.name} ${near.action} · 이 위치에서 ${near.km}km`);
    matches.push({ message: m, reasons, ...(near ? { near } : {}) });
  }
  return { matches, ...(release && !matches.length ? { released: release } : {}) };
}

/* 2차: 1차 해당 문자가 있을 때 위험/주의. 없으면 'none'(기존 위험 단계 화면 그대로). */
export function alertCheck(items: ReadonlyArray<OfficialMessage>, risk: AIRiskAnalysis, point: { lat: number; lng: number } | undefined, regionName: string | undefined, now = Date.now()): AlertCheck {
  const { matches, released } = relevantAlerts(items, point, regionName, now);
  if (!matches.length) return { state: 'none', matches: [], ...(released ? { released } : {}) };
  const near = matches.find(m => m.near)?.near;
  const local = factorLine(risk);
  const uncertain = risk.level === '판단 보류';
  const n = `재난문자 ${matches.length}건`;
  if (near) return { state: 'triggered', level: '위험', matches, uncertain,
    why: [n, `${near.name} ${near.action}(${near.km}km)`, ...local],
    brief: `${n} · ${near.name} ${near.action.split('·')[0]} ${near.km}km`,
    // 11-19 한 화면 원칙: 행동 문장은 한 줄(약 15자). 대피시설은 바로 아래 버튼이 있어 문장에서 뺀다.
    action: '통제 장소·지하차도를 피하세요.' };
  if (risk.level === '위험' || risk.level === '경계') return { state: 'triggered', level: '위험', matches, uncertain,
    why: [n, ...local], brief: `${n} · 이 위치도 비·통제 강함`,
    action: '하천변·지하차도를 피하세요.' };
  return { state: 'triggered', level: '주의', matches, uncertain,
    why: [n, ...(uncertain ? ['이 위치 자료 확인 불가'] : local)],
    brief: uncertain ? `${n} · 이 위치 자료 확인 불가` : `${n} · 이 위치는 아직 비 약함`,
    action: uncertain ? '재난문자와 현장 안내를 따르세요.' : '대피시설을 미리 확인하세요.' };
}

/* 2차 판단에 쓴 이 위치의 자료 한 줄씩(쓸 수 있는 것만). */
function factorLine(risk: AIRiskAnalysis): string[] {
  return (risk.factors ?? []).filter(f => f.available || (f.id === 'river' && f.value.includes('표준유역 참고')) || f.id === 'flood').map(f => {
    if (f.id === 'flood') return `침수 예상 구역(홍수위험지도) ${f.value.split(' · ')[0]}`;
    if (f.id === 'rain') return `지금 비 ${f.value}`;
    if (f.id === 'forecast') return `1시간 예보 ${f.value}`;
    if (f.id === 'river') return `하천 ${f.value}`;
    if (f.id === 'traffic') { const n = parseInt(String(f.value), 10); return n > 0 ? `도로 통제 ${n}곳` : '주변 도로 통제 없음'; }
    return `${f.label} ${f.value}`;
  });
}
