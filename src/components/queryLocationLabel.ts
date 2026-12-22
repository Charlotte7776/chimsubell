import { QUERY_LOCATION_PRESETS } from '../domain/queryLocations';
export function queryLocationLabel(location: {lat:number;lng:number;address?:string}, gps = false): string {
  if (location.address && location.address !== '주소 확인 불가') return location.address;
  if (gps) return '현재 위치 · 주소 미확인';
  const preset = Object.values(QUERY_LOCATION_PRESETS).find(p => Math.abs(p.lat-location.lat)<.000001 && Math.abs(p.lng-location.lng)<.000001);
  return preset ? `${preset.label} 기본 조회 지점` : '선택한 조회 지점 · 주소 미확인';
}
