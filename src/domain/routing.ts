import type { LiveRoute, RiskZone, RouteCandidate, RouteSafetyCheck, RouteSegmentCheck } from '../types';
import type {Geometry,Position} from 'geojson';
import {intersects,validateGeometry} from '../validation/geometry';
import { isFresh } from './risk';
export type Point = { lat: number; lng: number };
export const ROUTE_GEOMETRY_POLICY={maxRoadJoinGapM:5,safetyBufferM:30} as const;
export const validPoint=(p:Point)=>!!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=32&&p.lat<=39&&p.lng>=124&&p.lng<=132;

export function distanceMeters(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function segmentDistance(p: Point, a: Point, b: Point) {
  const scale = 111195, cos = Math.cos(p.lat * Math.PI / 180);
  const ax=(a.lng-p.lng)*scale*cos, ay=(a.lat-p.lat)*scale, bx=(b.lng-p.lng)*scale*cos, by=(b.lat-p.lat)*scale;
  const dx=bx-ax, dy=by-ay;
  const t=Math.max(0,Math.min(1, -(ax*dx+ay*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(ax+t*dx, ay+t*dy);
}
export function hazardFootprint(zone:RiskZone):Geometry {
  if(!validPoint(zone)||!Number.isFinite(zone.radius??0)||(zone.radius??0)<0||(zone.radius??0)>10000)throw new Error('위험정보 좌표·반경 확인 필요');
  let geometry:Geometry;
  if(zone.geometryKind!==undefined&&!['point','line','polygon'].includes(zone.geometryKind))throw new Error('위험정보 도형 분류 확인 필요');
  if(zone.footprint!==undefined){
    if(!zone.footprint)throw new Error('위험정보 원본 도형 누락');
    if(!['LineString','MultiLineString','Polygon','MultiPolygon'].includes(zone.footprint.type))throw new Error('위험정보 도형 유형 확인 필요');
    geometry=zone.footprint;
  }else if(zone.geometryKind==='line'||zone.geometryKind==='polygon'){
    if(!zone.geometry?.length||!zone.geometry.every(validPoint))throw new Error('위험정보 도형 좌표 누락');
    const coordinates=zone.geometry.map(point=>[point.lng,point.lat]);
    if(zone.geometryKind==='line')geometry={type:'LineString',coordinates};
    else {if(coordinates.length<3)throw new Error('침수 면 도형 좌표 부족');const first=coordinates[0],last=coordinates.at(-1)!;if(first[0]!==last[0]||first[1]!==last[1])coordinates.push(first);geometry={type:'Polygon',coordinates:[coordinates]};}
  }else {
    if(zone.geometry&&!zone.geometry.every(validPoint))throw new Error('위험정보 좌표 오류');
    geometry={type:'Point',coordinates:[zone.lng,zone.lat]};
  }
  validateGeometry(geometry);return geometry;
}
const asPoint=(position:Position):Point=>({lng:position[0],lat:position[1]});
function footprintEdges(geometry:Geometry):Point[][] {
  if(geometry.type==='LineString')return [geometry.coordinates.map(asPoint)];
  if(geometry.type==='MultiLineString')return geometry.coordinates.map(line=>line.map(asPoint));
  if(geometry.type==='Polygon')return geometry.coordinates.map(ring=>ring.map(asPoint));
  if(geometry.type==='MultiPolygon')return geometry.coordinates.flatMap(polygon=>polygon.map(ring=>ring.map(asPoint)));
  return [];
}
export function intersectsHazard(path: Point[], zone: RiskZone, buffer:number=ROUTE_GEOMETRY_POLICY.safetyBufferM) {
  if (!path.length) return false;
  if(!path.every(validPoint)||!Number.isFinite(buffer)||buffer<0)throw new Error('경로 좌표·검사 완충거리 확인 필요');
  const geometry=hazardFootprint(zone),radius=(zone.radius??(geometry.type==='Point'?100:0))+buffer;
  const pathShape:Geometry=path.length===1?{type:'Point',coordinates:[path[0].lng,path[0].lat]}:{type:'LineString',coordinates:path.map(p=>[p.lng,p.lat])};
  if(intersects(pathShape,geometry))return true; // Includes boundary/collinear contact; preserves holes.
  if(geometry.type==='Point')return path.length===1?distanceMeters(path[0],zone)<=radius:path.slice(1).some((p,i)=>segmentDistance(zone,path[i],p)<=radius);
  const lines=footprintEdges(geometry);
  if(path.length===1)return lines.some(line=>line.slice(1).some((q,i)=>segmentDistance(path[0],line[i],q)<=radius));
  for(let i=1;i<path.length;i++) {
    if(lines.some(line=>line.slice(1).some((q,j)=>segmentDistance(q,path[i-1],path[i])<=radius||segmentDistance(line[j],path[i-1],path[i])<=radius||segmentDistance(path[i-1],line[j],q)<=radius||segmentDistance(path[i],line[j],q)<=radius)))return true;
  }
  return false;
}
export function activeHazards(zones: RiskZone[], now=Date.now()) {
  return zones.filter(z=>(!z.observedAt||!Number.isFinite(Date.parse(z.observedAt))||Date.parse(z.observedAt)<=now)&&(!z.expiresAt || !Number.isFinite(Date.parse(z.expiresAt)) || Date.parse(z.expiresAt)>now));
}

export function selectRoute(candidates: RouteCandidate[], zones: RiskZone[], options: {
  trafficOk: boolean; trafficAt?: string; severeRain: boolean; demo?: boolean; now?: number; origin?:Point; destination?:Point;
}): LiveRoute {
  const now=options.now ?? Date.now(), hazards=activeHazards(zones,now);
  const validHazards=hazards.filter(zone=>{try{hazardFootprint(zone);return true;}catch{return false;}}),invalidHazard=validHazards.length!==hazards.length;
  const trafficFresh=options.trafficOk && !invalidHazard && isFresh(options.trafficAt,10,now);
  const evaluated=candidates.filter(c=>c.geometryIssues?.length||(c.path.length>=2 && c.path.every(validPoint) && Number.isFinite(c.distanceKm) && c.distanceKm>0 && Number.isFinite(c.durationMinutes) && c.durationMinutes>0 && (!options.origin||validPoint(options.origin))&&(!options.destination||validPoint(options.destination)))).map(c=>{
    const issues=[...(c.geometryIssues??[])];
    const segments=c.roadSegments;
    if(segments){
      const vertices=segments.flatMap(segment=>segment.path);
      if(!segments.length||new Set(segments.map(s=>s.id)).size!==segments.length||segments.some(s=>s.path.length<2||!s.path.every(validPoint))||vertices.length!==c.path.length||vertices.some((p,i)=>p.lat!==c.path[i]?.lat||p.lng!==c.path[i]?.lng))issues.push('도로 구간과 전체 좌표가 일치하지 않습니다.');
      for(let i=1;i<segments.length;i++)if(segments[i-1].path.length&&segments[i].path.length&&distanceMeters(segments[i-1].path.at(-1)!,segments[i].path[0])>ROUTE_GEOMETRY_POLICY.maxRoadJoinGapM)issues.push('도로 구간 연결을 확인하지 못했습니다.');
    }
    if(issues.length)return {...c,path:[],geometryIssues:issues,hazardIds:[],reasons:issues,status:'unverified' as const,segmentChecks:[]};
    const checks:RouteSegmentCheck[]=[];
    const inspect=(segmentId:string,roadName:string,path:Point[],scope:RouteSegmentCheck['scope'])=>{
      const hit=validHazards.filter(zone=>intersectsHazard(path,zone)),underpassByName=/지하차도|지하도로/.test(roadName);
      checks.push({segmentId,roadName,pointCount:path.length,hazardIds:hit.map(z=>z.id),underpassByName,scope,status:hit.length||(options.severeRain&&underpassByName)?'blocked':!trafficFresh?'unverified':'non-overlap'});
    };
    if(segments)segments.forEach(segment=>inspect(segment.id,segment.name,segment.path,'provider-road'));
    else inspect(c.id+':full-path',c.roadNames.join(' · '),c.path,'legacy-polyline');
    if(options.origin)inspect(c.id+':access-origin','출발 접근선(실제 도로 확인 아님)',[options.origin,c.path[0]],'access-connector');
    if(options.destination)inspect(c.id+':access-destination','시설 접근선(실제 진입로 확인 아님)',[c.path.at(-1)!,options.destination],'access-connector');
    const hitIds=new Set(checks.flatMap(check=>check.hazardIds)),hit=validHazards.filter(zone=>hitIds.has(zone.id));
    const reasons=hit.map(z=>`${z.name} ${z.type} 구간과 겹침`);
    if(options.severeRain && c.roadNames.some(name=>/지하차도|지하도로/.test(name))) reasons.push('강한 강수 시 지하차도 포함 경로 제외');
    return {...c, hazardIds:[...hitIds],reasons,status:reasons.length ? 'blocked' as const : 'candidate' as const,segmentChecks:checks};
  });
  const survivors=evaluated.filter(c=>c.status==='candidate').sort((a,b)=>a.durationMinutes-b.durationMinutes || a.distanceKm-b.distanceKm);
  const chosen=survivors[0];
  const invalidCandidates=evaluated.filter(c=>c.status==='unverified').length;
  const status = !evaluated.length ? 'unavailable' : !chosen ? invalidCandidates?'unverified':'blocked' : !trafficFresh ? 'unverified' : 'candidate';
  const message=status==='blocked' ? '모든 후보가 위험구간과 겹칩니다. 다른 대피시설을 선택하세요.' :
    status==='unverified' ? invalidCandidates&&!chosen?'도로 구간 좌표를 검증하지 못한 후보가 있어 안내를 보류합니다.':invalidHazard?'수신 위험 도형에 오류가 있어 경로 검증을 보류합니다.':'최신 도로위험 자료가 없어 경로 검증을 보류합니다.' :
    status==='unavailable' ? '실제 도로 경로를 찾지 못했습니다.' : '현재 수신 정보 범위에서 위험구간과 겹치지 않은 조건부 후보입니다.';
  const rejectedIds=new Set(evaluated.filter(c=>c.status==='blocked').flatMap(c=>c.hazardIds));
  const underpassRejected=evaluated.some(c=>c.reasons.some(reason=>reason.includes('지하차도')));
  const safetyChecks: RouteSafetyCheck[] = [
    { id:'candidate', label:'도로 후보 생성', status:evaluated.length?'pass':'unknown', detail:evaluated.length?`${evaluated.length}개 후보의 전체 좌표를 검사했습니다.`:'도로 경로 후보를 받지 못했습니다.' },
    { id:'traffic', label:'통제자료 신선도', status:trafficFresh?'pass':'unknown', detail:trafficFresh?'UTIC 수신 10분 이내 자료입니다.':'최신 통제자료가 없어 안내를 보류합니다.' },
    { id:'geometry',label:'도로 구간 좌표 검증',status:!evaluated.length||invalidCandidates&&!chosen?'unknown':'pass',detail:chosen?`${chosen.segmentChecks?.filter(check=>check.scope!=='access-connector').length??0}개 구간의 전체 좌표를 검사했습니다. ${invalidCandidates}개 좌표 미확인 후보는 제외했습니다.`:'도로 구간의 좌표·연결을 확인해야 합니다.' },
    { id:'overlap', label:'침수·통제 중첩', status:!evaluated.length||invalidCandidates&&!chosen||invalidHazard||!trafficFresh?'unknown':chosen?'pass':'blocked', detail:!trafficFresh?'최신 위험정보·도형 검증이 완료되지 않아 비중첩을 확정하지 않습니다.':chosen?`${evaluated.filter(c=>c.status==='blocked').length}개 후보를 제외하고 수신 정보 범위의 비중첩 후보를 찾았습니다.`:invalidCandidates?'미확인 후보가 있어 전면 차단으로 단정하지 않습니다.':'모든 후보가 수신된 위험구간과 겹칩니다.' },
    { id:'underpass', label:'지하차도 선별', status:underpassRejected&&!chosen?'blocked':'unknown', detail:underpassRejected&&chosen?'지하차도 명칭 포함 후보 제외. 선택 경로도 시설 목록과의 완전 대조는 미완료입니다.':underpassRejected?'지하차도 포함 후보만 확인되어 안내하지 않습니다.':chosen?'도로명만으로 모든 지하차도를 확인할 수 없어 시설 대조가 필요합니다.':'검사 가능한 선택 후보가 없습니다.' },
  ];
  return { source: options.demo ? '시연용 도로망' : '카카오모빌리티·UTIC 교차 검사', status, message,
    checkedAt:new Date(now).toISOString(),expiresAt:new Date(now+5*60_000).toISOString(),
    selectedId:status==='candidate'?chosen?.id:undefined,
    path:status==='candidate'?chosen.path:[], distanceKm:status==='candidate'?chosen.distanceKm:0,
    durationMinutes:status==='candidate'?chosen.durationMinutes:0,
    candidates:evaluated, avoidedHazards:status==='candidate'?rejectedIds.size:0, hazards, demo:options.demo,
    safetyGrade:status==='candidate'?'조건부 통과':status==='blocked'?'차단':'안내 보류', safetyChecks,
    limitations:['위험정보에 등록되지 않은 침수는 확인할 수 없습니다.', '지점 기반 위험 반경은 추정 범위입니다. 실제 침수 면·통제 선 자료가 제공된 경우에만 해당 도형을 검사합니다.', '도로 구간 ID는 응답 순서로 만든 내부 검사 ID이며 UTIC 공식 linkId 연결을 의미하지 않습니다.', '도로 연결 오차 5m 이내 허용은 내부 좌표 검증 정책이며 현장 안전 기준이 아닙니다.', '시설까지의 접근선 검사는 실제 진입도로·도보 경로·개방 확인을 대신하지 않습니다.', '지하차도 전체 목록과 시설별 실제 통제 여부는 미확인입니다. 현장 통제를 우선 확인하세요.'] };
}
