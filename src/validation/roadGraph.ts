import type { Position, LineString } from 'geojson';
import { distanceMeters } from '../domain/routing';
import { intersects } from './geometry';
import type { Evidence, RouteCase } from './schema';

export const within=(record:Evidence,at:number)=>record.timePrecision==='exact'&&!!record.startAt&&Date.parse(record.startAt)<=at&&(!record.endAt||at<Date.parse(record.endAt));
const asPoint=(p:Position)=>({lng:p[0],lat:p[1]});
const length=(g:LineString)=>g.coordinates.slice(1).reduce((s,p,i)=>s+distanceMeters(asPoint(p),asPoint(g.coordinates[i])),0);
type Path = { roadIds: string[]; coordinates: Position[]; distanceM: number };

export function shortestPath(roads:Evidence[],origin:string,destination:string,excluded=new Set<string>()):Path|null {
  const edges=new Map<string,{to:string;road:Evidence;reverse:boolean;length:number}[]>(),nodePositions=new Map<string,Position>();
  for(const road of roads) {
    if(road.kind!=='road'||road.geometry.type!=='LineString'||!road.from||!road.to)throw new Error('도로 구간 형식을 확인하세요.');
    const coords=road.geometry.coordinates;
    for(const [id,pt] of [[road.from,coords[0]],[road.to,coords.at(-1)!]] as [string,Position][]) {
      const prev=nodePositions.get(id);if(prev&&distanceMeters(asPoint(prev),asPoint(pt))>2)throw new Error('같은 도로 노드 ID의 좌표가 2m 이상 다릅니다: '+id);
      nodePositions.set(id,pt);
    }
    if(excluded.has(road.id))continue;
    const distance=length(road.geometry);
    if(distance<=0)throw new Error('길이가 0인 도로 구간');
    const add=(from:string,to:string,reverse:boolean)=>edges.set(from,[...(edges.get(from)??[]),{to,road,reverse,length:distance}]);
    add(road.from,road.to,false);if(road.direction==='both')add(road.to,road.from,true);
  }
  if(!nodePositions.has(origin)||!nodePositions.has(destination)||origin===destination)return null;
  const costs=new Map([[origin,0]]),previous=new Map<string,{from:string;road:Evidence;reverse:boolean}>(),visited=new Set<string>();
  while(true) {
    let current:string|undefined,cost=Infinity;
    for(const [id,c] of costs)if(!visited.has(id)&&c<cost){current=id;cost=c;}
    if(current===undefined||current===destination)break;
    visited.add(current);
    for(const edge of edges.get(current)??[])if(cost+edge.length<(costs.get(edge.to)??Infinity)) {
      costs.set(edge.to,cost+edge.length);previous.set(edge.to,{from:current,road:edge.road,reverse:edge.reverse});
    }
  }
  if(!costs.has(destination))return null;
  const chain:{road:Evidence;reverse:boolean}[]=[];let node=destination;
  while(node!==origin){const step=previous.get(node);if(!step)return null;chain.unshift(step);node=step.from;}
  return {roadIds:chain.map(c=>c.road.id),coordinates:chain.flatMap((c,i)=>{const coords=(c.road.geometry as LineString).coordinates;const oriented=c.reverse?[...coords].reverse():coords;return i?oriented.slice(1):oriented;}),distanceM:costs.get(destination)!};
}

export function inspectRouteCase(records:Evidence[],c:RouteCase) {
  const at=Date.parse(c.at),scope=records.filter(r=>r.eventId===c.eventId);
  const roads=scope.filter(r=>r.kind==='road'&&r.verified&&within(r,at)&&r.availableAt&&Date.parse(r.availableAt)<=at);
  const known=scope.filter(r=>(r.kind==='flood'||r.kind==='closure')&&r.verified&&within(r,at)&&r.availableAt&&Date.parse(r.availableAt)<=at);
  const truth=scope.filter(r=>(r.kind==='flood'||r.kind==='closure')&&r.verified&&within(r,at));
  const roadChecks=roads.map(r=>({roadId:r.id,knownHits:known.filter(h=>intersects(r.geometry,h.geometry)).map(h=>h.id),truthHits:truth.filter(h=>intersects(r.geometry,h.geometry)).map(h=>h.id)}));
  const excluded=new Set(roadChecks.filter(r=>r.knownHits.length).map(r=>r.roadId));
  const direct=shortestPath(roads,c.originNode,c.destinationNode),detour=shortestPath(roads,c.originNode,c.destinationNode,excluded);
  const fresh=c.controlsComplete&&!!c.controlsCheckedAt&&Date.parse(c.controlsCheckedAt)<=at&&at-Date.parse(c.controlsCheckedAt)<=600_000;
  const status=!direct?'unavailable':!fresh?'abstained':!detour?'all_blocked':detour.roadIds.join('|')===direct.roadIds.join('|')?'direct':'detour';
  const selected=(status==='direct'||status==='detour')?detour:null;
  const truthHits=selected?roadChecks.filter(r=>selected.roadIds.includes(r.roadId)&&r.truthHits.length).map(r=>r.roadId):[];
  const directTruthHits=direct?roadChecks.filter(r=>direct.roadIds.includes(r.roadId)&&r.truthHits.length).map(r=>r.roadId):[];
  return {id:c.id,eventId:c.eventId,at:c.at,synthetic:scope.some(r=>r.synthetic),status,direct,detour:selected,roadChecks,blockedRoadIds:[...excluded],directTruthHits,selectedTruthHits:truthHits,
    retrospectiveKnownHazardMiss:selected?truthHits.length>0:null,
    safety:'수신 도형·제공 도로망 범위 검사이며 실제 통행 안전성 인증이 아닙니다. 미확인 침수는 분모로 삼지 않습니다.'};
}
