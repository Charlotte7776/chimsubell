// 11-20 대피시설 주변 도로 CCTV(ITS 국가교통정보센터 cctvInfo, 국도·위임국도).
// - 대피소 건물이 아니라 주변 도로·다리를 비춘다. 관제 담당자 참고용이고, 판단은 담당자가 한다.
// - 키(ITS_API_KEY)와 원본 영상 주소는 브라우저로 보내지 않는다. 영상은 서버가 짧은 MP4를 대신 받아 전달한다.
// - 11-20 its.go.kr 가 운영 서버(클라우드) 접속을 받지 않아, PC에서 받은 카메라 목록 파일(CCTV_LIST_FILE)을 대신 쓴다.
//   영상 서버(cctvsec.ktict.co.kr)는 운영 서버에서 열린다. 실시간 목록 조회는 실패하면 30분 동안 다시 시도하지 않는다.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';

// 11-20 ITS 오픈API는 하루 호출 수가 제한된다(사용자 확인: 약 100회). 카메라 위치·주소는 거의 안 바뀌므로 목록은 6시간마다만 다시 받고,
// 하루 40회(한도의 40%)를 넘기면 그날은 저장된 목록만 쓴다. 영상(cctvsec.ktict.co.kr)은 오픈API가 아니라서 이 한도에 들지 않는다.
export const CCTV_POLICY = { nearKm: 1, maxNear: 3, gridDeg: 0.2, listTtlMs: 6 * 60 * 60_000, maxLiveCallsPerDay: 40, clipTtlMs: 60_000, clipMaxBytes: 12 * 1024 * 1024, timeoutMs: 15_000 } as const;
export type CctvCamera = { id: string; name: string; lat: number; lng: number };
type Stored = CctvCamera & { url: string };
export type NearCamera = CctvCamera & { distanceKm: number };

const lists = new Map<string, { at: number; items: Stored[] }>();
const byId = new Map<string, Stored>();
const clips = new Map<string, { at: number; body: Buffer; type: string }>();

let fileList: Stored[] | null | undefined, liveDownUntil = 0;
let liveDay = '', liveCalls = 0;
function takeLiveCall(now = Date.now()) {
  const day = new Date(now + 9 * 3600_000).toISOString().slice(0, 10); // 한국 날짜 기준으로 초기화
  if (day !== liveDay) { liveDay = day; liveCalls = 0; }
  if (liveCalls >= CCTV_POLICY.maxLiveCallsPerDay) return false;
  liveCalls += 1; return true;
}
export function liveCallsToday() { return liveCalls; }
// 11-23 ITS 영상 주소는 며칠 뒤 만료된다 → PC에서 목록을 다시 받아 올리면 재시작 없이 읽도록, 1분마다 파일 수정 시각을 본다.
let fileMtime = 0, fileCheckedAt = 0;
function listFile(now = Date.now()): Stored[] | null {
  const path = process.env.CCTV_LIST_FILE || (process.env.CACHE_DIR ? process.env.CACHE_DIR.replace(/\/+$/, '') + '/its-cctv-list.json' : '');
  if (fileList !== undefined && now - fileCheckedAt < 60_000) return fileList;
  fileCheckedAt = now;
  let mtime = 0; try { mtime = path && existsSync(path) ? statSync(path).mtimeMs : 0; } catch { mtime = 0; }
  if (fileList !== undefined && mtime === fileMtime) return fileList;
  let next: Stored[] | null = null;
  try { next = mtime ? parseCctvList(JSON.parse(readFileSync(path, 'utf8'))) : null; } catch { next = null; }
  // 새 파일이 깨졌으면 예전 목록을 그대로 쓴다.
  if (!next?.length && fileList?.length && mtime) return fileList;
  fileList = next; fileMtime = mtime;
  if (fileList) { for (const c of fileList) byId.set(c.id, c); clips.clear(); lists.clear(); }
  return fileList;
}
export function resetCctvForTests() { fileList = undefined; fileMtime = 0; fileCheckedAt = 0;liveDownUntil = 0; liveDay = ''; liveCalls = 0; lists.clear(); byId.clear(); clips.clear(); }
export function cctvEnabled() { return !!process.env.ITS_API_KEY || !!listFile()?.length; }
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return 6371 * Math.hypot(x, y);
}
export function cameraId(name: string, lat: number, lng: number) {
  return createHash('sha256').update(`${name}|${lat.toFixed(5)}|${lng.toFixed(5)}`).digest('hex').slice(0, 16);
}
export function parseCctvList(raw: unknown): Stored[] {
  const data = (raw as { response?: { data?: unknown } })?.response?.data ?? (raw as { data?: unknown })?.data;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const out: Stored[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const name = String(r.cctvname ?? '').trim().slice(0, 60), lat = Number(r.coordy), lng = Number(r.coordx), url = String(r.cctvurl ?? '');
    if (!name || !(lat >= 32 && lat <= 39 && lng >= 124 && lng <= 132) || !/^https?:\/\//.test(url)) continue;
    out.push({ id: cameraId(name, lat, lng), name, lat, lng, url });
  }
  return out;
}
export function nearestCameras(items: CctvCamera[], point: { lat: number; lng: number }, km: number = CCTV_POLICY.nearKm, n: number = CCTV_POLICY.maxNear): NearCamera[] {
  return items.map(c => ({ id: c.id, name: c.name, lat: c.lat, lng: c.lng, distanceKm: Math.round(kmBetween(point, c) * 100) / 100 }))
    .filter(c => c.distanceKm <= km).sort((a, b) => a.distanceKm - b.distanceKm).slice(0, n);
}

async function listFor(point: { lat: number; lng: number }): Promise<Stored[]> {
  const g = CCTV_POLICY.gridDeg, gx = Math.floor(point.lng / g) * g, gy = Math.floor(point.lat / g) * g, cell = `${gx.toFixed(1)},${gy.toFixed(1)}`;
  const hit = lists.get(cell);
  if (hit && Date.now() - hit.at < CCTV_POLICY.listTtlMs) return hit.items;
  const fromFile = listFile();
  if (!process.env.ITS_API_KEY || Date.now() < liveDownUntil || !takeLiveCall()) { if (hit) return hit.items; if (fromFile) return fromFile; throw new Error('cctv list unavailable'); }
  try { return await liveList(gx, gy, g, cell); }
  catch (error) { liveDownUntil = Date.now() + 30 * 60_000; if (fromFile) return fromFile; throw error; }
}
async function liveList(gx: number, gy: number, g: number, cell: string): Promise<Stored[]> {
  // 칸 경계 근처 대피소를 위해 이웃 칸만큼(약 1km) 넓혀 조회한다.
  const pad = 0.02, url = new URL('https://openapi.its.go.kr:9443/cctvInfo');
  url.search = new URLSearchParams({ apiKey: process.env.ITS_API_KEY ?? '', type: 'its', cctvType: '2', minX: (gx - pad).toFixed(4), maxX: (gx + g + pad).toFixed(4), minY: (gy - pad).toFixed(4), maxY: (gy + g + pad).toFixed(4), getType: 'json' }).toString();
  const r = await fetch(url, { signal: AbortSignal.timeout(6_000) });
  if (!r.ok) throw new Error('cctv list ' + r.status);
  const items = parseCctvList(await r.json());
  lists.set(cell, { at: Date.now(), items });
  for (const c of items) byId.set(c.id, c);
  return items;
}

export async function camerasNear(point: { lat: number; lng: number }) {
  if (!cctvEnabled()) return { enabled: false as const, items: [] as NearCamera[] };
  return { enabled: true as const, items: nearestCameras(await listFor(point), point) };
}
/** 11-23 CCTV 자동 순찰 후보: 반경 km 안 카메라(가까운 순, 최대 n대). */
export async function camerasWithin(point: { lat: number; lng: number }, km: number, n: number) {
  if (!cctvEnabled()) return { enabled: false as const, items: [] as NearCamera[] };
  return { enabled: true as const, items: nearestCameras(await listFor(point), point, km, n) };
}
export function knownCamera(id: string): CctvCamera | undefined { listFile(); const c = byId.get(id); return c && { id: c.id, name: c.name, lat: c.lat, lng: c.lng }; }

// 영상 주소는 시간이 지나면 바뀔 수 있어서, 목록을 다시 받은 뒤 같은 카메라의 최신 주소를 쓴다.
export async function cameraClip(id: string): Promise<{ body: Buffer; type: string } | null> {
  listFile(); // 서버 재시작 직후 목록 조회 없이 영상부터 요청해도 찾을 수 있게
  const cam = byId.get(id);
  if (!cam || !cctvEnabled()) return null;
  const hit = clips.get(id);
  if (hit && Date.now() - hit.at < CCTV_POLICY.clipTtlMs) return hit;
  const fresh = (await listFor(cam).catch(() => [])).find(c => c.id === id) ?? cam;
  const r = await fetch(fresh.url, { signal: AbortSignal.timeout(CCTV_POLICY.timeoutMs), redirect: 'follow' });
  const type = r.headers.get('content-type') ?? '';
  if (!r.ok || !/video|octet-stream/i.test(type)) throw new Error('cctv clip ' + r.status);
  const size = Number(r.headers.get('content-length') ?? 0);
  if (size > CCTV_POLICY.clipMaxBytes) throw new Error('cctv clip too large');
  const body = Buffer.from(await r.arrayBuffer());
  if (body.length > CCTV_POLICY.clipMaxBytes) throw new Error('cctv clip too large');
  const out = { at: Date.now(), body, type: /mp4/i.test(type) ? 'video/mp4' : type };
  clips.set(id, out);
  if (clips.size > 40) clips.delete(clips.keys().next().value!);
  return out;
}
