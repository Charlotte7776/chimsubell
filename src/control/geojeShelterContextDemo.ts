// 11-20 A 시연: 거제 실제 대피시설 4곳의 위치에 "호우 가정" 상황을 넣어 대피소 주변 상황 카드를 보여 준다.
// 하천 수위·강수는 가상 값이다. 재난문자 장소·시민 제보는 관제 묶음 분석 시연(geojeClusterDemo)과 같은 가상 자료를 쓴다.
// 실제 관측·실제 시설 상태가 아니다. CCTV 영상만 실제(ITS)다.
import { buildShelterContext, type ShelterContext } from '../domain/shelterContext';
import { geojeDemoSignals } from './geojeClusterDemo';

export const GEOJE_CONTEXT_DEMO_NOTE = '가상 호우 상황 · 시설 위치만 실제 · 하천·강수·문자·제보는 가상 · CCTV 영상은 실제';
type DemoShelter = { id: string; name: string; lat: number; lng: number; river: { name: string; level: number; status: string; change10m: number | null; distanceKm: number; sameBasin: boolean }; rain: { now: number; next1h: number } };
export const GEOJE_CONTEXT_SHELTERS: DemoShelter[] = [
  { id: 'ctx-gohyeon', name: '고현동주민자치센터', lat: 34.88211, lng: 128.61861, river: { name: '고현천 가상 관측소', level: 3.42, status: '경계', change10m: 0.34, distanceKm: 0.6, sameBasin: true }, rain: { now: 42, next1h: 55 } },
  { id: 'ctx-jangpyeong', name: '장평동주민센터', lat: 34.88943, lng: 128.60946, river: { name: '고현천 가상 관측소', level: 3.42, status: '경계', change10m: 0.34, distanceKm: 1.4, sameBasin: false }, rain: { now: 35, next1h: 40 } },
  { id: 'ctx-jangpyeong-ms', name: '거제장평중학교', lat: 34.88618, lng: 128.60625, river: { name: '고현천 가상 관측소', level: 3.42, status: '경계', change10m: 0.34, distanceKm: 1.6, sameBasin: false }, rain: { now: 18, next1h: 25 } },
  { id: 'ctx-okpo2', name: '옥포2동 행정복지센터', lat: 34.89670, lng: 128.68751, river: { name: '옥포천 가상 관측소', level: 0.82, status: '안전', change10m: 0.02, distanceKm: 0.9, sameBasin: true }, rain: { now: 12, next1h: 15 } },
];

export function geojeShelterContexts(now = Date.now()): Array<{ shelter: DemoShelter; context: ShelterContext }> {
  const signals = geojeDemoSignals(now);
  const alerts = signals.filter(s => s.kind === 'alert').map(s => ({ id: s.id, issuedAt: s.at, text: s.text, places: [{ name: s.place ?? s.label, action: '통제', lat: s.lat, lng: s.lng }] }));
  const hazards = signals.filter(s => s.kind === 'report').map(s => ({ lat: s.lat, lng: s.lng }));
  const at = new Date(now - 4 * 60_000).toISOString();
  return GEOJE_CONTEXT_SHELTERS.map(shelter => ({ shelter, context: buildShelterContext(shelter, {
    river: { ok: true, stationName: shelter.river.name, waterLevel: shelter.river.level, status: shelter.river.status, distanceKm: shelter.river.distanceKm, basinMatched: shelter.river.sameBasin, observedAt: at },
    riverChange10m: shelter.river.change10m,
    rain: { ok: true, currentRainfall: shelter.rain.now, expectedRainfall1h: shelter.rain.next1h, observedAt: at },
    alerts, hazards, cctv: null, now,
  }) }));
}
