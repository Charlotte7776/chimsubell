// 11-22 장애인 모드(접근성 설정). 어르신 모드처럼 큰 스위치 하나로 켜고, 켜면 '보기 어려워요(시각)' / '듣기 어려워요(청각)'을 고른다.
// 어르신 모드(화면 구성)와 별개다. 이 값은 보기·알림 방식만 바꾸고 위험 판단에는 쓰지 않는다. 글자 크기는 displayPreferences의 textScale.
export const ACCESSIBILITY_KEY = 'rainpath.accessibility.v1';
export const LEGACY_VOICE_KEY = 'rainpath.voice-guide.v1';

export interface AccessibilityPrefs {
  on: boolean;       // 장애인 모드 큰 스위치
  vision: boolean;   // 보기 어려워요
  hearing: boolean;  // 듣기 어려워요
  autoRead: boolean; // 첫 화면 자동 읽기 + 소리로 듣기 버튼
  vibrate: boolean;  // 위험 단계별 진동
  contrast: boolean; // 고대비
}
export type AccessibilityFeature = 'autoRead' | 'vibrate' | 'contrast';
export const DEFAULT_ACCESSIBILITY: AccessibilityPrefs = { on: false, vision: false, hearing: false, autoRead: false, vibrate: false, contrast: false };
const KEYS = Object.keys(DEFAULT_ACCESSIBILITY) as (keyof AccessibilityPrefs)[];

export function parseAccessibility(value: unknown): AccessibilityPrefs | null {
  if (typeof value !== 'string') return null;
  try {
    const raw = JSON.parse(value);
    if (!raw || typeof raw !== 'object') return null;
    const out = { ...DEFAULT_ACCESSIBILITY };
    for (const k of KEYS) out[k] = raw[k] === true;
    // 11-22 첫 판(큰 스위치 없음)으로 저장된 값: 하나라도 켜져 있으면 장애인 모드 켜짐으로 본다.
    if (raw.on === undefined) out.on = out.vision || out.hearing || out.autoRead || out.vibrate || out.contrast;
    if (!out.on) return { ...DEFAULT_ACCESSIBILITY };
    return out;
  } catch { return null; }
}
// 새 값이 없을 때만 옛 음성 안내 'on'을 '장애인 모드 + 보기 어려워요 + 자동 읽기 + 진동'으로 옮긴다. 새 값이 있으면(꺼 둔 값 포함) 옛 값은 보지 않는다.
export function readAccessibility(storage?: { getItem(key: string): string | null } | null): AccessibilityPrefs {
  try {
    const current = parseAccessibility(storage?.getItem(ACCESSIBILITY_KEY));
    if (current) return current;
    if (storage?.getItem(LEGACY_VOICE_KEY) === 'on') return { ...DEFAULT_ACCESSIBILITY, on: true, vision: true, autoRead: true, vibrate: true };
  } catch { /* 저장소 막힘 */ }
  return { ...DEFAULT_ACCESSIBILITY };
}
export function writeAccessibility(storage: { setItem(key: string, value: string): void } | null | undefined, prefs: AccessibilityPrefs): boolean {
  if (!storage) return false;
  try { storage.setItem(ACCESSIBILITY_KEY, JSON.stringify(prefs)); return true; } catch { return false; }
}
// 큰 스위치: 켜면 도움을 고르게 하고(아직 아무것도 안 켬), 끄면 모두 끈다.
export function setMaster(_prefs: AccessibilityPrefs, on: boolean): AccessibilityPrefs {
  return on ? { ...DEFAULT_ACCESSIBILITY, on: true } : { ...DEFAULT_ACCESSIBILITY };
}
// 빠른 설정을 켜면 그 도움에 맞는 기능을 함께 켜고, 끄면 다른 도움이 쓰지 않는 기능만 끈다. 경고음은 여기서 끄지 않는다(보호자·잔존 청력).
export function applyPreset(prefs: AccessibilityPrefs, preset: 'vision' | 'hearing', on: boolean): AccessibilityPrefs {
  const next = { ...prefs, on: prefs.on || on, [preset]: on };
  if (preset === 'vision') {
    if (on) Object.assign(next, { autoRead: true, vibrate: true, contrast: true });
    else Object.assign(next, { autoRead: false, contrast: false, vibrate: next.hearing ? prefs.vibrate : false });
  } else {
    if (on) Object.assign(next, { vibrate: true });
    else if (!next.vision) next.vibrate = false;
  }
  return next;
}
export const accessibilityOn = (p: AccessibilityPrefs) => p.on;
