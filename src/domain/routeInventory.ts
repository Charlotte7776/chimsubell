import type { LiveRoute, RouteCandidate } from '../types';
import { distanceMeters, intersectsHazard, validPoint } from './routing';

export interface UnderpassInventory {
  version: 1; sourceUrl: string; referenceDate: string; retrievedAt: string; sourceSha256: string;
  complete: false; region: '거제시';
  items: Array<{id:string;name:string;start:{lat:number;lng:number};end:{lat:number;lng:number};registeredLengthM:number;quality:'endpoint-approximation'|'length-conflict'|'coincident-endpoints'}>;
}
export function validInventory(value: UnderpassInventory | null): value is UnderpassInventory {
  return !!value && value.version === 1 && value.complete === false && value.region === '거제시' && value.sourceUrl === 'https://www.data.go.kr/data/15081955/fileData.do' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.referenceDate) && Date.parse(value.referenceDate) <= Date.now() && /^[a-f0-9]{64}$/.test(value.sourceSha256) &&
    Array.isArray(value.items) && value.items.length > 0 && value.items.length <= 1000 && value.items.every(i => !!i && typeof i.id === 'string' && typeof i.name === 'string' && validPoint(i.start) && validPoint(i.end) && Number.isFinite(i.registeredLengthM) && i.registeredLengthM > 0 && ['endpoint-approximation','length-conflict','coincident-endpoints'].includes(i.quality));
}
// Endpoint lines are review evidence, NOT surveyed road centrelines or closure polygons.
// A match can withhold a high-rain candidate but can never certify or create a path.
export function inspectRouteInventory(route: LiveRoute, inventory: UnderpassInventory | null, severeRain: boolean): LiveRoute {
  if (!validInventory(inventory)) return {...route,limitations:[...route.limitations,'공식 지하차도 목록을 읽지 못했습니다. 도로명 선별 외 시설 대조는 미확인입니다.']};
  const candidates: RouteCandidate[] = route.candidates.map(candidate => {
    const matches = inventory.items.filter(item => {
      if (!candidate.path.length) return false;
      const zone = {id:item.id,type:'지하차도' as const,name:item.name,lat:item.start.lat,lng:item.start.lng,description:'등록 끝점 검토선',radius:0,geometryKind:'line' as const,geometry:[item.start,item.end]};
      // A bad length must not turn a long, unverified chord into an exclusion area.
      return item.quality === 'endpoint-approximation' && distanceMeters(item.start,item.end) > 1
        ? intersectsHazard(candidate.path,zone,30)
        : [item.start,item.end].some(p => intersectsHazard(candidate.path,{...zone,...p,geometryKind:'point',geometry:undefined},50));
    }).map(item => ({id:item.id,name:item.name,quality:item.quality}));
    return {...candidate,inventoryMatches:matches,...(severeRain && matches.length && candidate.status === 'candidate' ? {
      status:'unverified' as const,reasons:[...candidate.reasons,'강한 강수 · 공식 목록 지하차도 끝점 근접: 실제 도로·통제 확인 전 안내 보류']
    } : {})};
  });
  let result: LiveRoute = {...route,candidates,inventoryEvidence:{sourceUrl:inventory.sourceUrl,referenceDate:inventory.referenceDate,listedUnderpasses:inventory.items.length,complete:false}};
  if (route.status === 'candidate') {
    const chosen = candidates.filter(c => c.status === 'candidate').sort((a,b) => a.durationMinutes-b.durationMinutes || a.distanceKm-b.distanceKm)[0];
    result = chosen ? {...result,selectedId:chosen.id,path:chosen.path,distanceKm:chosen.distanceKm,durationMinutes:chosen.durationMinutes} :
      {...result,status:'unverified',safetyGrade:'안내 보류',selectedId:undefined,path:[],distanceKm:0,durationMinutes:0,avoidedHazards:0,message:'강한 강수 중 지하차도 등록 위치와 근접한 후보만 있어 실제 통행 확인 전 안내를 보류합니다.'};
  }
  result.safetyChecks = result.safetyChecks?.map(check => check.id === 'underpass' ? {...check,status:check.status === 'blocked' ? 'blocked' : 'unknown',
    detail:`공식 거제 지하차도 ${inventory.items.length}건의 등록 끝점 검토선 대조(기준 ${inventory.referenceDate}). 근접 후보 ${candidates.filter(c=>c.inventoryMatches?.length).length}개. 전체 목록·실제 선형·현재 통제 확인을 대신하지 않습니다.`} : check);
  result.limitations = [...result.limitations,'공식 목록은 누락 가능성이 있으며 끝점을 이은 선은 실제 지하차도 선형이 아닙니다. 좌표·연장 불일치 자료는 끝점 근접만 검토하고 침수·통제 도형으로 사용하지 않습니다.'];
  return result;
}
