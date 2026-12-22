import type {LiveRoute,Shelter} from '../types';
import {distanceMeters,validPoint} from './routing';
import {applyFacilityRouteGate,routeDestination} from './operations';

// 12-03 회피 경로: 침수벨이 검사한 우회 경로(DETOUR 후보)일 때만 경유지(via)를 함께 넘긴다. 사용자 GPS는 여전히 보내지 않는다.
export type NavigationDestination={name:string;lat:number;lng:number;via?:Array<{lat:number;lng:number}>};
export function navigationHandoff(route:LiveRoute|null|undefined,shelter:Shelter|undefined,expired:boolean,synthetic:boolean,now=Date.now()){
 const deny=(reason:string)=>({allowed:false as const,reason,destination:null});
 if(synthetic||route?.demo)return deny('합성 시연에서는 실제 내비를 실행하지 않아요.');
 // 12-09 실측: 모든 후보가 막혔는데 '다시 검사' 안내가 떠서 다시 눌러도 같은 결과였다 → 이유를 그대로 말한다.
 if(shelter&&route&&!expired&&route.status==='blocked')return deny('위험 구간을 피하는 길을 찾지 못해 내비로 연결하지 않아요. 다른 대피시설을 골라 주세요.');
 if(shelter&&route&&!expired&&route.status==='unverified')return deny('경로 검증이 보류되어 내비로 연결하지 않아요. 자료가 갱신되면 다시 검사해 주세요.');
 if(!shelter||!route||route.status!=='candidate'||expired)return deny('경로를 다시 검사한 뒤 연결해 주세요.');
 const checked=Date.parse(route.checkedAt),until=Date.parse(route.expiresAt);
 if(!Number.isFinite(checked)||!Number.isFinite(until)||checked>now||now-checked>5*60_000||until<=now)return deny('검사 유효시간이 지났어요. 다시 검사해 주세요.');
 if(!route.selectedId||!route.candidates.some(c=>c.id===route.selectedId&&c.status==='candidate')||route.path.length<2||!route.path.every(validPoint))return deny('선택한 경로의 좌표를 확인할 수 없어요.');
 const destination=routeDestination(shelter,now);
 if(!validPoint(destination)||!route.destination||!validPoint(route.destination)||distanceMeters(route.destination,destination)>5)return deny('시설 또는 출입구가 바뀌었어요. 다시 검사해 주세요.');
 if(applyFacilityRouteGate(route,shelter.operationalEvidence,destination,now).status!=='candidate')return deny('시설 폐쇄·접근 제한 등으로 안내를 보류해요.');
 if(typeof shelter.name!=='string'||!shelter.name.trim())return deny('시설 이름을 확인할 수 없어요.');
 const via=route.detour&&route.selectedId.startsWith('DETOUR')?route.detour.via.filter(validPoint).slice(0,3):safePathVia(route);
 return {allowed:true as const,reason:'',destination:{name:shelter.name.trim(),...destination,...(via.length?{via}:{})}};
}
// 12-09 브라우저 실측: 카카오 첫 추천 길이 막히고 '최단 시간' 등 다른 후보가 안전해 그 길을 골랐는데,
// 목적지만 넘기면 카카오내비가 막힌 첫 추천 길로 다시 안내할 수 있었다.
// → 막힌 후보가 있고 다른 후보를 골랐으면, 고른 길 위에서 막힌 길과 가장 멀리 떨어진 지점(최대 2곳)을 경유지로 넘긴다.
export const SAFE_VIA_POLICY={minSeparationM:40,secondPointGapM:300,maxPoints:2};
function pointToPathM(p:{lat:number;lng:number},path:Array<{lat:number;lng:number}>){
 const cos=Math.cos(p.lat*Math.PI/180),M=111_320;
 const xy=(q:{lat:number;lng:number})=>({x:(q.lng-p.lng)*M*cos,y:(q.lat-p.lat)*M});
 let best=Infinity;
 for(let i=0;i<path.length;i++){
  const a=xy(path[i]);
  if(i===0||path.length===1){best=Math.min(best,Math.hypot(a.x,a.y));continue;}
  const b=xy(path[i-1]),dx=a.x-b.x,dy=a.y-b.y,len2=dx*dx+dy*dy;
  const t=len2?Math.max(0,Math.min(1,-(b.x*dx+b.y*dy)/len2)):0;
  best=Math.min(best,Math.hypot(b.x+t*dx,b.y+t*dy));
 }
 return best;
}
export function safePathVia(route:Pick<LiveRoute,'selectedId'|'candidates'|'path'>,policy=SAFE_VIA_POLICY):Array<{lat:number;lng:number}>{
 const blocked=(route.candidates??[]).filter(c=>c.id!==route.selectedId&&c.status==='blocked'&&Array.isArray(c.path)&&c.path.length>1&&c.path.every(validPoint)).map(c=>c.path);
 const path=route.path??[];
 if(!blocked.length||path.length<3||!path.every(validPoint))return [];
 const scored=path.slice(1,-1).map(p=>({p,d:Math.min(...blocked.map(b=>pointToPathM(p,b)))})).filter(s=>s.d>=policy.minSeparationM);
 if(!scored.length)return [];
 const first=scored.reduce((a,b)=>b.d>a.d?b:a);
 const out=[first];
 const second=scored.filter(s=>distanceMeters(s.p,first.p)>=policy.secondPointGapM).sort((a,b)=>b.d-a.d)[0];
 if(second&&out.length<policy.maxPoints)out.push(second);
 // 진행 순서대로(고른 길 위 순서) 넘긴다.
 return out.sort((a,b)=>path.indexOf(a.p)-path.indexOf(b.p)).map(s=>({lat:s.p.lat,lng:s.p.lng}));
}
// Official destination-only URL. Never add the user's position, checked path,
// hazard geometry, or a claim that the receiving app preserves our checks.
export function kakaoMapDestinationUrl(destination:NavigationDestination){
 if(!validPoint(destination)||!destination.name.trim())throw new Error('Invalid navigation destination');
 return `https://map.kakao.com/link/to/${encodeURIComponent(destination.name)},${destination.lat},${destination.lng}`;
}
// 도보: 앱 안에 보행 경로 자료가 없으므로 카카오맵 앱의 도보 길찾기로 넘긴다(목적지만, by=foot).
// 출발지(sp)를 비워 두면 카카오맵이 자기 위치를 쓴다. 우리 GPS는 보내지 않는다.
export function walkHandoff(shelter:Shelter|undefined,synthetic:boolean,now=Date.now()){
 const deny=(reason:string)=>({allowed:false as const,reason,destination:null});
 if(synthetic)return deny('합성 시연에서는 외부 도보 길찾기를 열지 않아요.');
 if(!shelter)return deny('대피시설을 먼저 선택해 주세요.');
 if(typeof shelter.name!=='string'||!shelter.name.trim())return deny('시설 이름을 확인할 수 없어요.');
 const destination=routeDestination(shelter,now);
 if(!validPoint(destination))return deny('시설 좌표를 확인할 수 없어요.');
 return {allowed:true as const,reason:'',destination:{name:shelter.name.trim(),...destination}};
}
export function kakaoMapWalkUrl(destination:NavigationDestination){
 if(!validPoint(destination)||!destination.name.trim())throw new Error('Invalid navigation destination');
 return `kakaomap://route?ep=${destination.lat},${destination.lng}&by=foot`;
}
export function kakaoMapWalkFallbackUrl(destination:NavigationDestination){
 // 11-25: http → https(안드로이드 앱은 https 외부 주소만 열고, 일반 브라우저에서도 암호화 연결이 맞다).
 return kakaoMapWalkUrl(destination).replace('kakaomap://route','https://m.map.kakao.com/scheme/route');
}
export function kakaoNaviDestination(destination:NavigationDestination){
 if(!validPoint(destination)||!destination.name.trim())throw new Error('Invalid navigation destination');
 const base={name:destination.name,x:destination.lng,y:destination.lat,coordType:'wgs84' as const};
 const via=(destination.via??[]).filter(validPoint).slice(0,3);
 return via.length?{...base,viaPoints:via.map((p,i)=>({name:`우회 지점 ${i+1}`,x:p.lng,y:p.lat}))}:base;
}
