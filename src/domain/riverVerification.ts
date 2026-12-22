import type { Polygon, MultiPolygon } from 'geojson';
import type { LiveRiver } from '../types';
import { pointInGeometry, validateGeometry } from '../validation/geometry';
import { observationTime } from './risk';
import { exactTime } from '../validation/schema';
import { referenceWaterStatus } from './river';
import { segmentDistance } from './routing';

export type RiverPoint = { lat: number; lng: number };
export type BasinEvidence = {
  stationCode: string; riverName: string; basinId: string;
  verification: 'confirmed'; geometryRole: 'station-catchment';
  sourceUrl: string; verifiedAt: string; validFrom: string; validUntil: string;
  geometry: Polygon | MultiPolygon;
};
export function riverNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value).trim();
  if (!text || !/^-?\d+(?:\.\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}
export function riverCoordinate(value: unknown): number | null {
  const decimal = riverNumber(value);
  if (decimal !== null) return decimal;
  const match = typeof value === 'string' ? value.trim().match(/^(\d{1,3})-(\d{1,2})-(\d{1,2}(?:\.\d+)?)$/) : null;
  if (!match || Number(match[2]) >= 60 || Number(match[3]) >= 60) return null;
  return Number(match[1]) + Number(match[2])/60 + Number(match[3])/3600;
}
// Unlike the generic display parser, reject impossible dates and minute slots.
export function riverObservationTime(value: unknown): string | null {
  const text = String(value ?? '');
  if (!/^\d{12}$/.test(text)) return null;
  const iso = `${text.slice(0,4)}-${text.slice(4,6)}-${text.slice(6,8)}T${text.slice(8,10)}:${text.slice(10,12)}:00+09:00`;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const back = new Date(time + 9*3600000).toISOString().slice(0,16).replace(/\D/g,'');
  return back === text ? iso : null;
}
export function verifyThresholds(raw: Record<string, unknown>, waterLevel: number) {
  const thresholds = { attention: riverNumber(raw.attwl), warning: riverNumber(raw.wrnwl), alarm: riverNumber(raw.almwl), severe: riverNumber(raw.srswl) };
  const levels = [thresholds.attention, thresholds.warning, thresholds.alarm, thresholds.severe];
  const state: LiveRiver['thresholdValidation'] = levels.some(x => x === null || x <= 0) ? 'missing'
    : levels.some((n,i)=>i>0&&levels[i-1]!>=n!) ? 'invalid-order' : 'verified';
  return { thresholds, thresholdValidation: state, thresholdAvailable: state === 'verified',
    status: state === 'verified' ? referenceWaterStatus(waterLevel, { attention: thresholds.attention!, warning: thresholds.warning!, alarm: thresholds.alarm!, severe: thresholds.severe! }) : undefined };
}
export function verifyBasin(location: RiverPoint, station: { stationCode: string; riverName?: string; coordinates: RiverPoint }, evidence: BasinEvidence[], now = Date.now()): NonNullable<LiveRiver['basinVerification']> {
  const rules = evidence.filter(rule => rule.stationCode === station.stationCode);
  if (!rules.length) return { status: 'unverified', reason: '관측소와 조회 위치를 연결하는 확인된 유역 도형이 없습니다. 거리나 행정구역만으로 동일 유역을 추정하지 않습니다.' };
  for (const rule of rules) {
    try {
      const source = new URL(rule.sourceUrl);
      const verified = observationTime(exactTime(rule.verifiedAt) ?? undefined), start = observationTime(exactTime(rule.validFrom) ?? undefined), end = observationTime(exactTime(rule.validUntil) ?? undefined);
      if (source.protocol !== 'https:' || !source.hostname.endsWith('.go.kr') || source.username || source.password || source.hash ||
          [...source.searchParams.keys()].some(key => /(?:key|token|auth)/i.test(key)) ||
          rule.verification !== 'confirmed' || rule.geometryRole !== 'station-catchment' || !rule.basinId ||
          !rule.riverName || (station.riverName && rule.riverName !== station.riverName) || ![verified,start,end].every(Number.isFinite) ||
          verified > now || start > now || end <= now || start >= end || !['Polygon','MultiPolygon'].includes(rule.geometry?.type)) throw new Error('invalid evidence');
      validateGeometry(rule.geometry);
      if (!pointInGeometry([station.coordinates.lng,station.coordinates.lat],rule.geometry)) throw new Error('station outside');
      const polygons = rule.geometry.type === 'Polygon' ? [rule.geometry.coordinates] : rule.geometry.coordinates;
      const onBoundary = polygons.some(polygon => polygon.some(ring => ring.slice(1).some((point,i) =>
        segmentDistance(location,{lng:ring[i][0],lat:ring[i][1]},{lng:point[0],lat:point[1]}) <= 0.05)));
      if (!onBoundary && pointInGeometry([location.lng,location.lat],rule.geometry)) return { status: 'matched', reason: '확인된 관측소 유역 도형 안에 조회 위치가 포함됩니다. 침수 예측이나 현장 안전을 의미하지는 않습니다.', sourceUrl: rule.sourceUrl, basinId: rule.basinId };
    } catch { return { status: 'invalid', reason: '유역 근거의 출처·유효기간·관측소 연결 또는 도형을 확인할 수 없어 위험 판단에서 제외합니다.' }; }
  }
  return { status: 'outside', reason: '조회 위치가 확인된 관측소 유역 도형 밖에 있어 위험 판단에서 제외합니다.' };
}
