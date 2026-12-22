export function gpsCoordinates(coords:Pick<GeolocationCoordinates,'latitude'|'longitude'>) {
  const lat=coords.latitude,lng=coords.longitude;
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<32||lat>39||lng<124||lng>132)
    throw new Error('유효한 대한민국 위치를 확인하지 못했습니다. 위치를 다시 확인하거나 조회 위치를 직접 선택하세요.');
  return {lat,lng};
}
