// Presentation only: never persist coordinates or location consent.
// v2(11-01): 앱 소개 + 위치 정보 동의 창으로 바꿨다. 예전 창을 이미 닫은 기기에도 한 번 다시 보인다.
export const FIRST_VISIT_KEY = 'rainpath.location-introduction.v2';
type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void };
export function shouldIntroduceLocation(storage?: Pick<StorageLike, 'getItem'>): boolean {
  try { return storage?.getItem(FIRST_VISIT_KEY) !== 'seen'; } catch { return true; }
}
export function rememberIntroduction(storage?: Pick<StorageLike, 'setItem'>): void {
  try { storage?.setItem(FIRST_VISIT_KEY, 'seen'); } catch { /* Usable without storage. */ }
}
