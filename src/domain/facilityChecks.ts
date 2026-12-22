// 11-11 시설 연계: 사건이 뜨면 "인근 지하차도·지하주차장 통제 확인" 항목을 함께 띄운다.
// 오송 궁평2지하차도(2023)·부산 초량 제1지하차도(2020)는 지하차도 사전 통제가, 포항 아파트 지하주차장(2022)은
// 지하주차장 차량 이동 안내가 실패 지점이었다. 여기서 시설의 위험이나 통제 여부를 판정하지 않는다.
// 목록은 "사람이 확인할 곳"이며 전체 목록이 아니다(지도 검색 결과·공식 목록 일부).
import type {Incident} from './incidentRules';

export type FacilityKind='지하차도'|'지하주차장';
export interface FacilityCandidate{name:string;address:string;lat:number;lng:number;distanceM?:number;source:'kakao'|'official'}
export interface FacilityCheckItem extends FacilityCandidate{kind:FacilityKind;id:string}
export interface FacilityCenter{lat:number;lng:number;basis:'report'|'alert-place'|'region';label:string}
export interface FacilityChecks{center:FacilityCenter|null;region:string;items:FacilityCheckItem[];steps:ReadonlyArray<{kind:FacilityKind;text:string;lesson:string}>;limits:string;fetchedAt:string}

export const FACILITY_STEPS:ReadonlyArray<{kind:FacilityKind;text:string;lesson:string}>=[
 {kind:'지하차도',text:'지하차도 진입 통제(차단 시설·안내 전광판·현장 인력) 여부를 도로관리 부서에 확인',lesson:'오송 궁평2지하차도(2023)·부산 초량 제1지하차도(2020): 사전 통제가 늦었음'},
 {kind:'지하주차장',text:'지하주차장 차량 이동 자제·출입 통제 안내가 나갔는지 관리 주체(아파트·건물)에 확인',lesson:'포항 아파트 지하주차장(2022): 차량을 옮기러 내려갔다가 인명 피해'},
];
export const FACILITY_LIMITS='지도 검색과 공식 목록 일부로 찾은 후보입니다. 전체 목록이 아니며, 통제·침수 여부는 직접 확인해야 합니다.';
export const FACILITY_RADIUS_M:Record<FacilityKind,number>={지하차도:2000,지하주차장:700};

// 제보 사건은 regionName 에 '제보 좌표 위도, 경도'를 담는다(server.ts reportIntakeRows).
export function reportCoordinates(regionName:string):{lat:number;lng:number}|null{
 const m=/제보 좌표\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(regionName);if(!m)return null;
 const lat=Number(m[1]),lng=Number(m[2]);return lat>=32&&lat<=39&&lng>=124&&lng<=132?{lat,lng}:null;
}
// '경상남도 거제시, 경상남도 통영시' → '경상남도 거제시'. 지역 이름이 없으면 빈 문자열.
export function primaryRegion(regionName:string){
 if(reportCoordinates(regionName))return '';
 const first=regionName.split(/[,·]/)[0]?.trim()??'';return /미확인|가상|지도 확인/.test(first)?'':first;
}
// 주소 대조용 마지막 시·군·구 이름(예: '경상남도 거제시' → '거제시').
export const regionKey=(region:string)=>region.split(/\s+/).filter(t=>/(시|군|구)$/.test(t)).pop()??'';

const NAME_RULE:Record<FacilityKind,RegExp>={지하차도:/지하차도/,지하주차장:/지하\s?주차장/};
// 정류장·출구·편의시설처럼 시설 이름만 빌린 장소는 뺀다.
const NOT_FACILITY=/정류장|정류소|버스|출구|입구역|역\s|약국|편의점|카페|식당|상가|마트|공영자전거|교차로|사거리|삼거리|충전소/;
const meters=(a:{lat:number;lng:number},b:{lat:number;lng:number})=>{const R=6371000,toR=(d:number)=>d*Math.PI/180;const dLat=toR(b.lat-a.lat),dLng=toR(b.lng-a.lng);const h=Math.sin(dLat/2)**2+Math.cos(toR(a.lat))*Math.cos(toR(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h));};

export function pickFacilities(kind:FacilityKind,candidates:ReadonlyArray<FacilityCandidate>,opts:{center?:{lat:number;lng:number}|null;region?:string;limit?:number}={}):FacilityCheckItem[]{
 const key=opts.region?regionKey(opts.region):'',seen=new Set<string>(),out:FacilityCheckItem[]=[];
 for(const c of candidates){
  if(!Number.isFinite(c.lat)||!Number.isFinite(c.lng)||!NAME_RULE[kind].test(c.name)||NOT_FACILITY.test(c.name))continue;
  const distanceM=opts.center?Math.round(meters(opts.center,c)):c.distanceM;
  if(opts.center&&distanceM!==undefined&&distanceM>FACILITY_RADIUS_M[kind])continue;
  if(!opts.center&&key&&!c.address.includes(key))continue;
  const name=c.name.replace(/\s+/g,' ').trim(),dedupe=name.replace(/\s/g,'');if(seen.has(dedupe))continue;seen.add(dedupe);
  out.push({...c,name,kind,id:`${kind}:${dedupe}`,...(distanceM!==undefined?{distanceM}:{})});
 }
 return out.sort((a,b)=>(a.distanceM??1e9)-(b.distanceM??1e9)||(a.source==='official'?-1:0)).slice(0,opts.limit??5);
}

// 처리 이력에서 '시설 확인 · {이름} · {결과}' 기록을 찾아 항목별 마지막 결과를 돌려준다.
export const FACILITY_NOTE_PREFIX='시설 확인';
export const facilityNote=(item:{kind:FacilityKind;name:string},result:string)=>`${FACILITY_NOTE_PREFIX} · ${item.kind} ${item.name} · ${result}`;
export function facilityResults(incident:Pick<Incident,'history'>):Record<string,{result:string;at:string;actor:string}>{
 const out:Record<string,{result:string;at:string;actor:string}>={};
 for(const h of incident.history){const m=/^시설 확인 · (지하차도|지하주차장) (.+?) · (.+)$/.exec(h.note);if(m)out[`${m[1]}:${m[2].replace(/\s/g,'')}`]={result:m[3],at:h.at,actor:h.actor};}
 return out;
}
// 시설 확인 항목을 띄울 사건: 시민 제보·침수 문자·호우 특보·강수·하천·직접 접수 모두. 단, 닫힌 사건은 조회하지 않는다.
export const wantsFacilityChecks=(i:Pick<Incident,'state'>)=>i.state!=='closed';
