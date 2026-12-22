// 12-07 관제 "AI 의견"(본선 위원 C: 핵심 판단에 AI). 규칙 단계는 그대로 공식 단계로 두고,
// AI는 규칙 단계·점수를 보지 않은 채 같은 신호만 보고 따로 단계를 낸다. 둘이 다르면 담당자에게 "확인 필요"로 알린다.
// AI는 공식 단계를 바꾸지 않는다(낮추지도 올리지도 않음). 실측: AI 응답 1.3~4.1초(12-07, 운영 Haiku 5.5).
import type { SituationFacts } from './situationBrief';

export const OPINION_LEVELS = ['낮음', '주의', '경계', '위험'] as const;
export type OpinionLevel = typeof OPINION_LEVELS[number];
// 12-07 사용자: 글이 많다 → AI가 기댄 신호를 정해진 종류(아이콘)로도 받는다. 칩의 수치는 AI 글이 아니라 입력 자료에서 꺼낸다.
export const OPINION_SIGNALS = ['rain', 'river', 'alert', 'report', 'cctv', 'floodzone'] as const;
export type OpinionSignal = typeof OPINION_SIGNALS[number];
export type RiskOpinion = { level: OpinionLevel; signals: OpinionSignal[]; reasons: string[]; watch: string; source: 'ai' };
export type OpinionMatch = 'agree' | 'ai-higher' | 'ai-lower' | 'unknown';
export const OPINION_LIMITS = { reasons: 3, length: 60 } as const;

const short = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const rank = (level: string) => (OPINION_LEVELS as readonly string[]).indexOf(level);

/** AI에게 보낼 입력: 규칙 단계·점수를 빼서 규칙 결과에 끌려가지 않게 한다. 좌표·개인정보는 원래 없다. */
export function opinionInput(f: SituationFacts) {
  const { level: _level, score: _score, ...rest } = f;
  return rest;
}

/** 판정·지시 말투는 받지 않는다(공식 판단·대피 지시는 담당자 몫). */
const FORBIDDEN = /(안전합니다|안전하다|안전함|사용 가능|이용 가능|대피하십시오|대피하세요|대피 명령|침수될 것|예측됩니다)/;
// 12-07 운영 실측: AI가 근거에 입력 항목 이름(rainNow, forecast1h)을 그대로 쓴 적이 있다 → 담당자가 읽는 말로 바꾼다.
const FIELD_WORDS: [RegExp, string][] = [
  // 점으로 이어진 이름(river.level 등)을 먼저 바꾼다.
  [/\briver\.level\b/g, '하천 수위'], [/\briver\.status\b/g, '하천 상태'], [/\briver\.station\b/g, '하천 관측소'],
  [/\bfloodZone\.depthLabel\b/g, '침수 예상 깊이'], [/\bfloodZone\.raised\b/g, '침수 예상 구역 반영'],
  [/\bshelters\.closedOrFlooded\b/g, '폐쇄·침수 대피소'], [/\bshelters\.total\b/g, '대피소 수'],
  [/\balertsUnknown\b/g, '재난문자 수신 확인 안 됨'],
  [/\bforecastActual\b/g, '사후 관측'], [/\bforecast1h\b/g, '1시간 예보'], [/\brainNow\b/g, '현재 강수'],
  [/\bfloodZone\b/g, '침수 예상 구역'], [/\bdepthLabel\b/g, '예상 깊이'], [/\balertCount\b/g, '재난문자 수'],
  [/\bclosedOrFlooded\b/g, '폐쇄·침수 대피소'], [/\bshelters\b/g, '대피소'], [/\bclusters\b/g, '제보 묶음'],
  [/\balerts\b/g, '재난문자'], [/\bstation\b/g, '관측소'], [/\bcctv\b/g, 'CCTV'], [/\briver\b/g, '하천'],
];
/** forecastActual(과거 사례 재현)이면 forecast1h는 예보가 아니라 사후 관측이다. */
export const plainWords = (s: string, forecastActual = false) => FIELD_WORDS.reduce((t, [re, word]) => t.replace(re, forecastActual && word === '1시간 예보' ? '다음 1시간 실제 강수(사후 관측)' : word), s).replace(/\s+/g, ' ').trim();
// AI가 신호 종류를 하나도 고르지 않았으면 AI 자신의 근거 문장에서 찾는다(입력 자료 값이 없으면 칩은 어차피 안 생김).
const SIGNAL_WORDS: [OpinionSignal, RegExp][] = [
  ['rain', /강수|비[가 ]|강우|예보|mm/], ['river', /하천|수위/], ['alert', /재난문자|경보|주의보|통제/],
  ['report', /제보/], ['cctv', /CCTV/i], ['floodzone', /침수 예상|예상 구역/],
];
export function cleanOpinion(raw: unknown, forecastActual = false): RiskOpinion | null {
  const o = raw as { level?: unknown; reasons?: unknown; watch?: unknown };
  const level = typeof o?.level === 'string' ? o.level.trim() : '';
  if (rank(level) < 0) return null;
  const reasons = Array.isArray(o.reasons) ? o.reasons.filter((x): x is string => typeof x === 'string').map(x => short(plainWords(x, forecastActual), OPINION_LIMITS.length)).filter(x => x.length >= 4).slice(0, OPINION_LIMITS.reasons) : [];
  const watch = short(plainWords(String(o.watch ?? ''), forecastActual), OPINION_LIMITS.length);
  if (!reasons.length || !watch || [...reasons, watch].some(x => FORBIDDEN.test(x))) return null;
  let signals = Array.isArray((o as { signals?: unknown }).signals) ? [...new Set(((o as { signals: unknown[] }).signals).filter((x): x is OpinionSignal => (OPINION_SIGNALS as readonly unknown[]).includes(x)))] : [];
  if (!signals.length) signals = SIGNAL_WORDS.filter(([, re]) => reasons.some(r => re.test(r))).map(([k]) => k);
  return { level: level as OpinionLevel, signals, reasons, watch, source: 'ai' };
}

/** 아이콘 칩: AI가 고른 신호마다 입력 자료의 실제 값을 짧게. 자료에 값이 없으면 칩을 만들지 않는다. */
export function signalChips(f: SituationFacts, signals: readonly OpinionSignal[]): { key: OpinionSignal; label: string }[] {
  const value: Record<OpinionSignal, string | null> = {
    // 12-07 Codex: 지금 비가 0mm이고 예보만 있으면 '0mm'가 아니라 예보 값을 보여 준다.
    rain: f.rainNow !== null && (f.rainNow > 0 || f.forecast1h === null) ? `${f.rainNow}mm` : f.forecast1h !== null ? `+${f.forecast1h}mm` : null,
    river: f.river?.level !== null && f.river?.level !== undefined ? `${f.river.level}m${f.river.status ? ` ${f.river.status}` : ''}` : null,
    alert: f.alerts.length ? `${Math.max(f.alertCount ?? 0, f.alerts.length)}건` : null,
    report: f.clusters.length ? `${f.clusters.length}곳` : null,
    cctv: f.cctv ? '판독' : null,
    floodzone: f.floodZone ? f.floodZone.depthLabel || '구역 안' : null,
  };
  return signals.flatMap(key => (value[key] ? [{ key, label: value[key]! }] : []));
}

/** 한눈에 보는 짧은 판정(기호 + 2~5자). 자세한 문장은 opinionVerdict. */
export function opinionBadge(match: OpinionMatch, aiLevel: string): { tone: 'agree' | 'check' | 'note' | 'none'; mark: string; text: string } {
  if (match === 'agree') return { tone: 'agree', mark: '=', text: '일치' };
  if (match === 'ai-higher') return { tone: 'check', mark: '!', text: '확인 필요' };
  if (match === 'ai-lower') return { tone: 'note', mark: '↓', text: 'AI 낮게 봄' };
  return rank(aiLevel) >= 1 ? { tone: 'check', mark: '!', text: '확인 필요' } : { tone: 'none', mark: '–', text: '비교 안 함' };
}

/** 12-07 관제 "지금 할 일" 맨 위 한 줄: AI가 확인 필요를 띄웠거나 담당자가 단계를 올려 둔 동안만. */
export type OpinionStatus = { tone: 'agree' | 'check' | 'note' | 'none'; rule: string; ai?: string; override?: { level: string; expiresAt: string } | null };
export function opinionTodo(s: OpinionStatus | null | undefined): { label: string; value: string; detail: string; tone: 'urgent' | 'warn' } | null {
  if (!s) return null;
  if (s.override) {
    const until = new Date(s.override.expiresAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    // 색은 올린 단계를 따른다(위험·경계 빨강, 주의 노랑). 초록이면 '위험'이 안심처럼 보인다.
    return { label: '담당자 확인 단계', value: s.override.level, detail: `${until}까지 · 시민 앱에 표시 중 · 끝나기 전 다시 확인`, tone: s.override.level === '주의' ? 'warn' : 'urgent' };
  }
  if (s.tone !== 'check' || !s.ai) return null;
  return { label: 'AI 의견 확인 필요', value: `AI ${s.ai}`, detail: `규칙 '${s.rule || '판단 보류'}' · AI 의견 카드에서 근거 확인 · 필요하면 단계 올리기`, tone: 'urgent' };
}

/** 규칙 단계와 AI 의견 비교. 규칙이 '판단 보류'면 비교하지 않는다. */
export function compareOpinion(ruleLevel: string, aiLevel: string): OpinionMatch {
  const r = rank(ruleLevel), a = rank(aiLevel);
  if (r < 0 || a < 0) return 'unknown';
  return a === r ? 'agree' : a > r ? 'ai-higher' : 'ai-lower';
}

/** 화면 문구. AI가 높게 보면 확인 필요, 낮게 보면 참고(규칙 단계 유지). */
export function opinionVerdict(match: OpinionMatch, ruleLevel: string, aiLevel: string): { tone: 'agree' | 'check' | 'note' | 'none'; text: string } {
  if (match === 'agree') return { tone: 'agree', text: `규칙과 AI 모두 '${ruleLevel}'` };
  if (match === 'ai-higher') return { tone: 'check', text: `확인 필요 · AI는 '${aiLevel}'로 더 높게 봄 (공식 단계는 '${ruleLevel}' 유지)` };
  if (match === 'ai-lower') return { tone: 'note', text: `참고 · AI는 '${aiLevel}'로 더 낮게 봄 (공식 단계 '${ruleLevel}' 유지)` };
  // 규칙이 자료 부족으로 '판단 보류'인데 AI가 주의 이상으로 보면 놓치지 않게 확인 필요로 띄운다.
  if (rank(aiLevel) >= 1) return { tone: 'check', text: `확인 필요 · 규칙은 '${ruleLevel || '판단 보류'}'(자료 부족), AI는 '${aiLevel}'로 봄` };
  return { tone: 'none', text: `규칙은 '${ruleLevel || '판단 보류'}' · 자료가 모자라 비교하지 않아요 (AI 의견은 참고만)` };
}
