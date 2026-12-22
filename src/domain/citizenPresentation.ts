import type {ShelterRecommendation, LiveRoute, AIRiskAnalysis} from '../types';
import {distanceMeters, validPoint, type Point} from './routing';

// Display order only. Never turn a nearby but held facility into an eligible one.
export function nearestFacilities(items: ShelterRecommendation[], origin: Point) {
  return items.map(item=>({item,distanceKm:validPoint(origin)&&validPoint(item.shelter)?distanceMeters(origin,item.shelter)/1000:null}))
    .sort((a,b)=>(a.distanceKm??Infinity)-(b.distanceKm??Infinity)||a.item.shelter.name.localeCompare(b.item.shelter.name,'ko')||a.item.shelter.id.localeCompare(b.item.shelter.id));
}
export function citizenRiskHeadline(level:AIRiskAnalysis['level']) {
  return level==='위험'?'침수 위험!':level==='경계'?'침수 경계!':level??'판단 보류';
}
export function routeMapPresentation(route:LiveRoute|null,expired:boolean) {
  const drawable=!!route&&route.status==='candidate'&&!expired&&route.path.length>1&&route.path.every(validPoint);
  return {drawable,synthetic:!!route?.demo,
    title:expired?'이전 경로 · 재검사 필요':!drawable?'경로선 미확인':route?.demo?'시연용 경로 개념선':'제공기관 경로선',
    detail:expired?'최신 자료로 다시 검사하세요. 이전 경로선은 표시하지 않습니다.':!drawable?'시설 위치만 확인할 수 있습니다. 최신 자료로 다시 검사하세요.':route?.demo?'점선은 가상 좌표를 이은 예시입니다. 실제 도로·거리·시간이 아닙니다.':'받은 경로 좌표를 그대로 표시합니다. 현재 통행 안전은 별도 확인하세요.',
    color:route?.demo?'#9a6700':'#157347',strokeStyle:route?.demo?'dash':'solid'};
}
