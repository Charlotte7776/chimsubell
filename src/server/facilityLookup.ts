// 11-11 시설 연계: 사건 위치(제보 좌표 → 재난문자 해석 장소 → 시·군 이름) 주변의 지하차도·지하주차장 후보를 찾는다.
// 카카오 키워드 검색 결과와 공식 거제 지하차도 목록(data.go.kr 15081955)을 합친다. 결과는 6시간 메모리 캐시.
import {FACILITY_LIMITS,FACILITY_RADIUS_M,FACILITY_STEPS,pickFacilities,primaryRegion,regionKey,reportCoordinates,type FacilityCandidate,type FacilityCenter,type FacilityChecks,type FacilityKind} from '../domain/facilityChecks';
import type {Incident} from '../domain/incidentRules';

export type KeywordSearch=(query:string,near?:{lat:number;lng:number;radius:number})=>Promise<FacilityCandidate[]>;
export interface FacilityLookupDeps{
 search:KeywordSearch;
 alertPlaces?:(alertId:string)=>ReadonlyArray<{name:string;lat?:number;lng?:number}>|undefined;
 officialUnderpasses?:()=>Promise<ReadonlyArray<{name:string;region:string;lat:number;lng:number}>>;
 clock?:()=>number;
}
const TTL=6*3600_000;
export class FacilityLookup{
 private cache=new Map<string,{until:number;value:FacilityChecks}>();private pending=new Map<string,Promise<FacilityChecks>>();
 constructor(private deps:FacilityLookupDeps){}
 private now(){return (this.deps.clock??Date.now)();}
 center(incident:Pick<Incident,'key'|'regionName'>):FacilityCenter|null{
  const report=reportCoordinates(incident.regionName);if(report)return {...report,basis:'report',label:'제보 좌표'};
  if(incident.key.startsWith('alert:')){const p=this.deps.alertPlaces?.(incident.key.slice(6))?.find(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lng));
   if(p)return {lat:p.lat!,lng:p.lng!,basis:'alert-place',label:`재난문자 속 장소 '${p.name}'`};}
  return null;
 }
 async forIncident(incident:Pick<Incident,'id'|'key'|'regionName'|'updatedAt'>):Promise<FacilityChecks>{
  const cacheKey=incident.id,hit=this.cache.get(cacheKey);if(hit&&hit.until>this.now())return hit.value;
  const running=this.pending.get(cacheKey);if(running)return running;
  const task=this.build(incident).finally(()=>this.pending.delete(cacheKey));this.pending.set(cacheKey,task);
  const value=await task;if(this.cache.size>=300)this.cache.delete(this.cache.keys().next().value!);this.cache.set(cacheKey,{until:this.now()+TTL,value});return value;
 }
 private async build(incident:Pick<Incident,'key'|'regionName'>):Promise<FacilityChecks>{
  const center=this.center(incident),region=primaryRegion(incident.regionName),key=regionKey(region);
  const official=await (this.deps.officialUnderpasses?.().catch(()=>[])??Promise.resolve([]));
  const officialAsCandidates:FacilityCandidate[]=official.filter(o=>center||(key&&o.region.includes(key))).map(o=>({name:o.name,address:o.region,lat:o.lat,lng:o.lng,source:'official'}));
  const find=async(kind:FacilityKind)=>{
   if(center)return this.deps.search(kind,{lat:center.lat,lng:center.lng,radius:FACILITY_RADIUS_M[kind]}).catch(()=>[] as FacilityCandidate[]);
   // 위치 없이 시·군만 아는 사건: 지하차도만 이름으로 찾는다(지하주차장은 시·군 전체로는 너무 많아 일반 확인 항목만 띄운다).
   if(kind==='지하차도'&&key)return this.deps.search(`${region} 지하차도`).catch(()=>[] as FacilityCandidate[]);
   return [] as FacilityCandidate[];
  };
  const [under,parking]=await Promise.all([find('지하차도'),find('지하주차장')]);
  const items=[...pickFacilities('지하차도',[...officialAsCandidates,...under],{center,region,limit:6}),...pickFacilities('지하주차장',parking,{center,region,limit:4})];
  return {center,region,items,steps:FACILITY_STEPS,limits:center?FACILITY_LIMITS:`${FACILITY_LIMITS} 사건 위치를 특정할 수 없어 ${region||'지역'} 이름으로 찾은 지하차도만 보여 줍니다.`,fetchedAt:new Date(this.now()).toISOString()};
 }
}
