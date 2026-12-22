// 12-07 담당자 단계 올리기. 규칙은 자료 부족(판단 보류)이거나 낮게 보는데 AI·현장 확인으로 더 위험하다고 볼 때,
// 로그인한 관제 담당자가 그 지역 단계를 올린다. (유지 시간은 담당자가 정함, 기본 3시간) 원칙(사용자 결정 12-07):
//  - 올리기만: 규칙 단계보다 높은 단계로만. 규칙보다 낮추는 일은 없다(해제하면 규칙 단계로 돌아갈 뿐).
//  - 3시간 뒤 저절로 끝나고, 다시 확인하면 3시간을 새로 센다("확인된 위험 구간"과 같은 방식).
//  - 누가·언제·왜를 남긴다. 시민 앱에는 "담당자 확인: 위험"과 끝나는 시각만 보인다(이름은 관제에만).
export const LEVEL_OVERRIDE_HOURS = 3;
export const LEVEL_OVERRIDE_RADIUS_M = 3000;
// 12-07 사용자: 유지 시간도 담당자가 정한다. 기본 3시간, 30분~24시간(분 단위). 다시 확인하면 고른 시간만큼 새로 센다.
export const OVERRIDE_DURATION = { defaultMin: LEVEL_OVERRIDE_HOURS * 60, minMin: 30, maxMin: 24 * 60, presetsMin: [60, 120, 180, 360, 720] } as const;
export const validDuration = (m: unknown): m is number => Number.isSafeInteger(m) && (m as number) >= OVERRIDE_DURATION.minMin && (m as number) <= OVERRIDE_DURATION.maxMin;
export const durationLabel = (m: number) => (m % 60 === 0 ? `${m / 60}시간` : m > 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`);
export const RAISE_LEVELS = ['주의', '경계', '위험'] as const;
export type RaiseLevel = typeof RAISE_LEVELS[number];
const ORDER = ['낮음', '주의', '경계', '위험'] as const;
/** 판단 보류·모르는 값은 -1(무엇이든 그보다 높다). */
export const levelRank = (level: string | undefined) => (ORDER as readonly string[]).indexOf(level ?? '');

export type OverrideHistory = { at: string; actor: string; action: 'raise' | 'reconfirm' | 'release'; level: RaiseLevel; reason: string; durationMin?: number };
export type LevelOverrideRecord = {
  id: string; lat: number; lng: number; radius: number; region: string;
  level: RaiseLevel; ruleLevel: string; aiLevel?: string;
  actor: string; reason: string; confirmedAt: string; expiresAt: string; releasedAt?: string;
  /** 담당자가 정한 유지 시간(분). 예전 기록에는 없으며 그때는 3시간. */
  durationMin?: number;
  history: OverrideHistory[];
};
/** 시민 앱에 나가는 모양: 단계·확인 시각·끝나는 시각만(이름·사유 원문은 관제에만). */
export type PublicLevelOverride = { level: RaiseLevel; confirmedAt: string; expiresAt: string };

/** 올릴 수 있는 단계: 규칙보다 높은 것만. */
export function raiseChoices(ruleLevel: string | undefined): RaiseLevel[] {
  return RAISE_LEVELS.filter(l => levelRank(l) > levelRank(ruleLevel));
}
export function canRaise(ruleLevel: string | undefined, target: string): target is RaiseLevel {
  return (RAISE_LEVELS as readonly string[]).includes(target) && levelRank(target) > levelRank(ruleLevel);
}
export function isActiveOverride(o: Pick<LevelOverrideRecord, 'confirmedAt' | 'expiresAt' | 'releasedAt'> | null | undefined, now = Date.now()) {
  return !!o && !o.releasedAt && Date.parse(o.confirmedAt) <= now + 5000 && Date.parse(o.expiresAt) > now;
}
/** 같은 자리(약 100m 격자)에서 다시 확인하면 같은 기록을 이어 쓴다. */
export const overridePlaceKey = (lat: number, lng: number) => `${lat.toFixed(3)},${lng.toFixed(3)}`;

/** 12-07 Codex 점검: 지역을 바꾼 직후 예전 지역의 담당자 단계가 한 번 남아 새 지역에 위험 알림이 울릴 수 있었다
 *  → 제보 자료를 받은 위치(forLocation)가 지금 위치와 같을 때만 담당자 단계를 쓴다. */
export function overrideFor(community: { levelOverride?: PublicLevelOverride; forLocation?: { lat: number; lng: number } } | null | undefined, point: { lat: number; lng: number }): PublicLevelOverride | null {
  const at = community?.forLocation;
  if (!community?.levelOverride || !at) return null;
  const dy = (at.lat - point.lat) * 111_195, dx = (at.lng - point.lng) * 111_195 * Math.cos(point.lat * Math.PI / 180);
  if (!(Math.hypot(dx, dy) <= 30)) return null; // 같은 조회 위치(좌표 반올림 차이만 허용, 반경 경계 근처 이동도 새 응답을 기다림)
  return community.levelOverride;
}
/** 화면에 보일 단계: 규칙(또는 재난문자 반영) 단계와 담당자 단계 중 높은 쪽. 담당자 단계가 낮으면 무시(올리기만). */
export function displayLevel<T extends string | undefined>(base: T, override: PublicLevelOverride | null | undefined, now = Date.now()): T | RaiseLevel {
  if (!override || Date.parse(override.expiresAt) <= now) return base;
  return levelRank(override.level) > levelRank(base) ? override.level : base;
}
/** 담당자 단계가 실제로 화면 단계를 올렸는지. */
export function overrideRaises(base: string | undefined, override: PublicLevelOverride | null | undefined, now = Date.now()) {
  return !!override && Date.parse(override.expiresAt) > now && levelRank(override.level) > levelRank(base);
}
/** 시민 앱 한 줄. 지시가 아니라 사실(누가 확인했는지·언제까지). */
export function overrideLine(o: PublicLevelOverride) {
  const until = new Date(o.expiresAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  return `담당자 확인: ${o.level} · ${until}까지`;
}
/** 담당자가 올린 단계일 때 할 일 한 줄(자동 단계 문구 대신). */
export function overrideAction(level: RaiseLevel) {
  return level === '위험' ? '담당자가 위험으로 확인했어요. 재난문자·현장 통제를 따르고 지하·저지대를 피하세요.'
    : level === '경계' ? '담당자가 경계로 확인했어요. 지하·저지대를 피하고 대피 장소를 미리 확인하세요.'
    : '담당자가 주의로 확인했어요. 재난문자와 주변 물 고임을 확인하세요.';
}
