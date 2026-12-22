import type { LiveRoute, LiveSnapshot, LiveUpdate, ServiceStatus, UserLocation } from '../types';
import { readLiveStream } from './liveStream';
import { responseMessage } from './responseMessage';

async function readJson<T>(response: Response): Promise<T> {
  let payload:any;
  try{payload=await response.json();}catch{throw new Error('서버 응답 형식을 확인할 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.');}
  if (!response.ok) throw new Error(responseMessage(payload,'데이터 요청에 실패했습니다.'));
  return payload as T;
}
async function boundedJson<T>(url:string,timeoutMs:number):Promise<T> {
  const controller=new AbortController();
  const deadline=setTimeout(()=>controller.abort(new Error('요청 시간이 초과되었습니다. 최신 자료를 확인한 뒤 다시 시도해 주세요.')),timeoutMs);
  try{return await readJson<T>(await fetch(url,{signal:controller.signal}));}
  finally{clearTimeout(deadline);}
}

export async function fetchServiceStatus(): Promise<ServiceStatus> {
  const payload = await boundedJson<{ services: ServiceStatus }>('/api/status',10000);
  return payload.services;
}

export async function fetchLiveSnapshot(location: Pick<UserLocation, 'lat' | 'lng'>): Promise<LiveSnapshot> {
  const query = new URLSearchParams({ lat: String(location.lat), lng: String(location.lng) });
  return boundedJson<LiveSnapshot>(`/api/live?${query}`,150000);
}

export async function fetchLiveUpdates(location: Pick<UserLocation, 'lat' | 'lng'>, receive: (event: LiveUpdate) => void, signal: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  // Shelter cold-cache page batches can outlast an individual provider timeout.
  const deadline = setTimeout(() => controller.abort(new Error('기관별 조회 시간이 초과되었습니다. 도착한 자료만 유지합니다.')), 150_000);
  try {
    const query = new URLSearchParams({ lat: String(location.lat), lng: String(location.lng), stream: '1' });
    const response = await fetch(`/api/live?${query}`, { signal: controller.signal, headers: { Accept: 'text/event-stream' } });
    await readLiveStream(response, location, receive, controller.signal);
  } finally { clearTimeout(deadline); signal.removeEventListener('abort', abort); }
}

export type WalkCheckResponse = ({ ok: true; enabled: true; source: string; checkedAt: string; severeRain: boolean; stairFree?: boolean; detour?: import('../domain/detour').WalkDetour } & import('../domain/walkRouteCheck').WalkCheck) | { ok: false; enabled: false; message: string };
export async function fetchWalkCheck(origin: Pick<UserLocation, 'lat' | 'lng'>, destination: { lat: number; lng: number }, stairFree = false): Promise<WalkCheckResponse> {
  const query = new URLSearchParams({ origin: `${origin.lng},${origin.lat}`, destination: `${destination.lng},${destination.lat}` });
  if (stairFree) query.set('stairs', 'avoid');
  // 12-07 Codex 점검: 서버는 처음 조회 + 우회 3번(각 15초)까지 최대 60초인데 화면이 45초에 끊었다 → 70초.
  return boundedJson<WalkCheckResponse>(`/api/walk-route?${query}`, 70000);
}

export async function fetchVehicleRoute(
  origin: Pick<UserLocation, 'lat' | 'lng'>,
  destination: { lat: number; lng: number },
  shelterId?: string,
): Promise<LiveRoute> {
  const query = new URLSearchParams({
    origin: `${origin.lng},${origin.lat}`,
    destination: `${destination.lng},${destination.lat}`,
  });
  if(shelterId)query.set('shelterId',shelterId);
  // 12-07 Codex 점검: 서버 경로 조회 최대 5번(각 25초) = 125초인데 화면은 90초에 끊었다 → 130초.
  return boundedJson<LiveRoute>(`/api/directions?${query}`,130000);
}
