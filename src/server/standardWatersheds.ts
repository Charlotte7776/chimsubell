// 11-19 하천 "표준유역 참고"(올리기 전용). 본선 전 보강, 사용자 결정 2026-11-19.
// verifiedRiverBasins(관측소 전용 유역, 점수 반영)와 다른 낮은 단계다.
// 조건: 관측소와 조회 위치가 같은 WAMIS 표준유역 안 + 관측소 5km 이내. 효과: 하천 경계면 최소 경계, 심각이면 최소 위험.
// 하천이 낮다고 점수를 내리지 않는다. 근거: 거제 2026-08 재생에서 독봉교 심각 수위(01:00)가 첫 통제 문자(01:21)보다 먼저.
// 11-23 전국 확대: WAMIS 전국 표준유역 850개(watershedIndex.ts)가 있으면 전국 어디서나 같은 규칙으로 판정한다.
//   오송 궁평2지하차도(2023)와 미호강교 관측소는 같은 표준유역(301115 미호천하류)·1.0km → 이 규칙이면 하천 경보로 미리 올라갔다.
import type { MultiPolygon, Polygon } from 'geojson';
import { pointInGeometry } from '../validation/geometry';
import { WATERSHED_250302 } from './watershed250302';
import type { WatershedIndex } from './watershedIndex';
import type { LiveRiver } from '../types';

export const STANDARD_WATERSHED_POLICY = { maxDistanceKm: 5 } as const;
export const WAMIS_SOURCE_URL = 'https://map.wamis.go.kr:8445/';

export type StandardWatershedReference = { stationCode: string; basinId: string; basinName: string; sourceUrl: string; dataYear: number; geometry: Polygon | MultiPolygon };
export const standardWatershedReferences: StandardWatershedReference[] = [
  { stationCode: '2503635', basinId: '250302', basinName: '사등천', sourceUrl: WAMIS_SOURCE_URL, dataYear: 2010, geometry: WATERSHED_250302 },
];

let national: WatershedIndex | null = null;
export function setNationalWatershedIndex(index: WatershedIndex | null) { national = index && index.size ? index : null; }
export function nationalWatershedLoaded() { return national !== null; }

/** 두 점이 같은 전국 표준유역인지(전국 색인이 없으면 null = 모름). */
export function sameStandardWatershed(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  if (!national) return null;
  const x = national.lookup(a.lat, a.lng), y = national.lookup(b.lat, b.lng);
  return x && y && x.basinId === y.basinId ? x : null;
}

const reasonFor = (basinId: string, basinName: string) =>
  `관측소와 조회 위치가 같은 WAMIS 표준유역(${basinId} ${basinName}, 2010) 안에 있습니다. 관측소 전용 유역이 아니어서 하천 수위는 경계·심각일 때 위험 단계를 올리는 데만 씁니다.`;

export function standardWatershedMatch(location: { lat: number; lng: number }, station: { stationCode: string; coordinates: { lat: number; lng: number }; distanceKm: number }, refs = standardWatershedReferences): LiveRiver['standardWatershed'] {
  if (!(station.distanceKm <= STANDARD_WATERSHED_POLICY.maxDistanceKm)) return undefined;
  if (national) {
    const hit = sameStandardWatershed(location, station.coordinates);
    return hit ? { basinId: hit.basinId, basinName: hit.basinName, sourceUrl: WAMIS_SOURCE_URL, reason: reasonFor(hit.basinId, hit.basinName) } : undefined;
  }
  const ref = refs.find(r => r.stationCode === station.stationCode);
  if (!ref) return undefined;
  if (!pointInGeometry([station.coordinates.lng, station.coordinates.lat], ref.geometry)) return undefined;
  if (!pointInGeometry([location.lng, location.lat], ref.geometry)) return undefined;
  return { basinId: ref.basinId, basinName: ref.basinName, sourceUrl: ref.sourceUrl, reason: reasonFor(ref.basinId, ref.basinName) };
}
