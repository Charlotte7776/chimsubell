// 12-09 사용자 요청: 앱을 켤 때마다 거제(기본 조회 위치)로 돌아갔다.
// 사용자가 마지막으로 확인(GPS)하거나 직접 고른 위치를 이 기기에만 저장하고 다음 실행 때 그 위치에서 시작한다.
// 약 100m 단위(소수 셋째 자리)로 줄여 저장하고 서버로는 보내지 않는다. 이동 이력이 아니라 마지막 한 곳만 남긴다.
export const LAST_LOCATION_KEY = 'rainpath.lastLocation.v1';
export const LAST_LOCATION_MAX_AGE_MS = 30 * 24 * 3600_000;
export const LAST_LOCATION_LABEL = '지난번 위치 · 다시 확인해 주세요';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Point = { lat: number; lng: number };

const round = (v: number) => Math.round(v * 1000) / 1000;
// 대한민국 범위(gpsLocation과 같은 기준의 넉넉한 사각형). 범위 밖이면 저장·사용하지 않는다.
const inKorea = (p: Point) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat >= 33 && p.lat <= 38.7 && p.lng >= 124.5 && p.lng <= 131.9;

export function saveLastLocation(storage: Store | undefined, p: Point, now = Date.now()) {
  if (!p || !inKorea(p)) return;
  try { storage?.setItem(LAST_LOCATION_KEY, JSON.stringify({ lat: round(p.lat), lng: round(p.lng), savedAt: new Date(now).toISOString() })); } catch { /* 저장 불가 */ }
}

export function readLastLocation(storage: Store | undefined, now = Date.now()): Point | null {
  try {
    const v = JSON.parse(storage?.getItem(LAST_LOCATION_KEY) ?? 'null');
    if (!v || typeof v.lat !== 'number' || typeof v.lng !== 'number' || typeof v.savedAt !== 'string') return null;
    const at = Date.parse(v.savedAt);
    if (!Number.isFinite(at) || at > now + 60_000 || now - at > LAST_LOCATION_MAX_AGE_MS) return null;
    const p = { lat: round(v.lat), lng: round(v.lng) };
    return inKorea(p) ? p : null;
  } catch { return null; }
}
