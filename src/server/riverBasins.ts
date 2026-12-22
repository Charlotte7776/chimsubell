import type { BasinEvidence } from '../domain/riverVerification';
// Only reviewed, source-backed STATION CATCHMENTS belong here. Do not draw a
// guessed Geoje/Gohyeon bounding box or treat an administrative boundary as one.
// No official machine-readable catchment has been obtained yet.
export const verifiedRiverBasins: BasinEvidence[] = [];

// Reviewed official candidate, NOT station-catchment evidence. This metadata is
// for explaining why scoring remains disabled; it must never join the list above.
export const riverBasinReviewNotes = [{
  stationCode: '2503635',
  sourceUrl: 'https://map.wamis.go.kr:8445/',
  basinId: '250302',
  geometryRole: 'standard-watershed' as const,
  reason: 'WAMIS 공식 표준유역 SHP(자료년도 2010)를 좌표 대조했습니다. 독봉교와 거제 기본 조회 지점은 250302 사등천 표준유역에 포함되지만, 독봉교 관측소 전용 유역 또는 조회 위치와 관측소의 수문 연결 근거는 아닙니다. 이 표준유역으로 위험점수 적용을 허용하지 않습니다.',
}];
