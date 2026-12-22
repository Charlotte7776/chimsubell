export type DisplayMode = 'standard' | 'senior';
export const DISPLAY_MODE_KEY = 'rainpath.display-mode.v1';
// 음성 안내(장애인 모드)는 어르신 모드와 별개의 설정이다. 설정 화면에서만 켠다.
export const VOICE_GUIDE_KEY = 'rainpath.voice-guide.v1';
export interface DisplayStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

// A local appearance preference only. Never store location, consent, tokens,
// provider payloads, or risk decisions together with this value.
export function parseDisplayMode(value: unknown): DisplayMode {
  return value === 'senior' ? 'senior' : 'standard';
}
export function readDisplayMode(storage?: Pick<DisplayStorage,'getItem'> | null): DisplayMode {
  try { return parseDisplayMode(storage?.getItem(DISPLAY_MODE_KEY)); } catch { return 'standard'; }
}
export function writeDisplayMode(storage: Pick<DisplayStorage,'setItem'> | null | undefined, mode: DisplayMode): boolean {
  if (!storage || !['standard','senior'].includes(mode)) return false;
  try { storage.setItem(DISPLAY_MODE_KEY,mode); return true; } catch { return false; }
}
// 12-10 발표 QR(?start=standard): 예전에 어르신 모드를 켜 둔 휴대폰도 일반 화면부터 시작한다.
// 평소 주소로 열면 저장된 어르신 모드를 그대로 지킨다. QR 주소였으면 true(주소 정리는 qrEntry.ts).
export function startInStandardView(search: string, storage: Pick<DisplayStorage,'setItem'> | null | undefined): boolean {
  if (new URLSearchParams(search).get('start') !== 'standard') return false;
  writeDisplayMode(storage, 'standard');
  return true;
}
// 11-22 글자 크기(100~200%). 휴대폰 글자 크기 설정과 따로, 앱 화면만 키운다.
export const TEXT_SCALE_KEY = 'rainpath.text-scale.v1';
export const TEXT_SCALES = [100, 125, 150, 175, 200] as const;
export type TextScale = typeof TEXT_SCALES[number];
export function parseTextScale(value: unknown): TextScale {
  const n = Number(value);
  return (TEXT_SCALES as readonly number[]).includes(n) ? n as TextScale : 100;
}
export function readTextScale(storage?: Pick<DisplayStorage,'getItem'> | null): TextScale {
  try { return parseTextScale(storage?.getItem(TEXT_SCALE_KEY)); } catch { return 100; }
}
export function writeTextScale(storage: Pick<DisplayStorage,'setItem'> | null | undefined, scale: TextScale): boolean {
  if (!storage || !(TEXT_SCALES as readonly number[]).includes(scale)) return false;
  try { storage.setItem(TEXT_SCALE_KEY, String(scale)); return true; } catch { return false; }
}
export function parseVoiceGuide(value: unknown): boolean { return value === 'on'; }
// 11-23: '보기 어려워요'가 글자를 150%로 키우기 전 크기를 기억해, 끄면 되돌린다.
// 값: 숫자(키우기 전 크기) | 'manual'(사용자가 직접 고름 → 되돌리지 않음) | ''·없음(기억 없음).
export const SCALE_BEFORE_VISION_KEY = 'rainpath.text-scale.before-vision.v1';
type ScaleStorage = Pick<DisplayStorage,'getItem'|'setItem'> | null | undefined;
const get = (s: ScaleStorage) => { try { return s?.getItem(SCALE_BEFORE_VISION_KEY) ?? null; } catch { return null; } };
const put = (s: ScaleStorage, v: string) => { try { s?.setItem(SCALE_BEFORE_VISION_KEY, v); } catch { /* 저장 못 해도 화면은 바뀐다 */ } };
const isScale = (v: string | null) => v !== null && v !== '' && v !== 'manual' && parseTextScale(v) === Number(v);
export function rememberScaleBeforeVision(storage: ScaleStorage, current: TextScale) {
  if (!isScale(get(storage))) put(storage, String(current));
}
export function markManualScale(storage: ScaleStorage) { put(storage, 'manual'); }
/** 보기 어려워요(또는 장애인 모드)를 끌 때의 글자 크기. visionWasOn: 기억이 없을 때(이전 버전에서 켠 경우) 150%를 100%로 되돌릴지. */
export function scaleAfterVisionOff(storage: ScaleStorage, current: TextScale, visionWasOn = true): TextScale {
  const saved = get(storage);
  if (saved === 'manual') return current;
  if (isScale(saved)) { put(storage, ''); return parseTextScale(saved); }
  return visionWasOn && current === 150 ? 100 : current;
}
export function readVoiceGuide(storage?: Pick<DisplayStorage,'getItem'> | null): boolean {
  try { return parseVoiceGuide(storage?.getItem(VOICE_GUIDE_KEY)); } catch { return false; }
}
export function writeVoiceGuide(storage: Pick<DisplayStorage,'setItem'> | null | undefined, enabled: boolean): boolean {
  if (!storage || typeof enabled !== 'boolean') return false;
  try { storage.setItem(VOICE_GUIDE_KEY, enabled ? 'on' : 'off'); return true; } catch { return false; }
}
