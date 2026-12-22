import type {RouteCandidate,RouteRoadSegment} from '../types';
import {distanceMeters,validPoint,ROUTE_GEOMETRY_POLICY} from '../domain/routing';

export const MAX_ROAD_JOIN_GAP_M=ROUTE_GEOMETRY_POLICY.maxRoadJoinGapM; // Prototype tolerance, not safety validation.
export function parseKakaoRoutes(payload:any,priority='RECOMMEND'):RouteCandidate[] {
  if(!Array.isArray(payload?.routes))throw new Error('도로 경로 응답 형식이 올바르지 않습니다.');
  return payload.routes.filter((route:any)=>route?.result_code===0).map((route:any,index:number)=>{
    const id=`${priority}-${index}`,issues:string[]=[],segments:RouteRoadSegment[]=[];
    const sections=route.sections;
    if(!Array.isArray(sections)||!sections.length)issues.push('도로 구간 목록 누락');
    else sections.forEach((section:any,sectionIndex:number)=>{
      if(!Array.isArray(section?.roads)||!section.roads.length){issues.push(`구간 ${sectionIndex+1} 도로 좌표 누락`);return;}
      section.roads.forEach((road:any,roadIndex:number)=>{
        const vertices=road?.vertexes;
        if(!Array.isArray(vertices)||vertices.length<4||vertices.length%2!==0||vertices.some((n:any)=>typeof n!=='number'||!Number.isFinite(n))){issues.push(`구간 ${sectionIndex+1} 도로 ${roadIndex+1} 좌표 배열 오류`);return;}
        const path=Array.from({length:vertices.length/2},(_,i)=>({lng:vertices[i*2],lat:vertices[i*2+1]}));
        if(!path.every(validPoint)){issues.push(`구간 ${sectionIndex+1} 도로 ${roadIndex+1} 좌표 범위 오류`);return;}
        segments.push({id:`${id}:section-${sectionIndex}:road-${roadIndex}`,name:String(road.name??''),sectionIndex,roadIndex,path});
      });
    });
    for(let i=1;i<segments.length;i++)if(distanceMeters(segments[i-1].path.at(-1)!,segments[i].path[0])>MAX_ROAD_JOIN_GAP_M)issues.push(`도로 ${i}→${i+1} 좌표 연결이 ${MAX_ROAD_JOIN_GAP_M}m보다 벌어짐`);
    const distance=route.summary?.distance,duration=route.summary?.duration;
    if(typeof distance!=='number'||!Number.isFinite(distance)||distance<=0||typeof duration!=='number'||!Number.isFinite(duration)||duration<=0)issues.push('경로 거리·소요시간 오류');
    const flattened=segments.flatMap(segment=>segment.path);
    if(flattened.length<2||!flattened.some(point=>distanceMeters(point,flattened[0])>0))issues.push('유효한 전체 경로 좌표 없음');
    const guides=(Array.isArray(sections)?sections:[]).flatMap((section:any)=>(Array.isArray(section?.guides)?section.guides:[]).filter((g:any)=>validPoint({lat:g?.y,lng:g?.x})).map((g:any)=>({lat:g.y,lng:g.x,instruction:String(g.guidance??g.name??'')})));
    return {id,distanceKm:Number.isFinite(distance)?distance/1000:0,durationMinutes:Number.isFinite(duration)?Math.max(1,Math.ceil(duration/60)):0,
      path:issues.length?[]:flattened,roadNames:[...new Set(segments.map(s=>s.name))],guides,roadSegments:segments,geometryIssues:issues,
      hazardIds:[],reasons:issues,status:issues.length?'unverified':'candidate'};
  });
}
