import {queryRegion,canonicalProvince,regionProvinces,type NationalQueryRegion} from '../domain/nationalRegions';
import {OfficialAlerts} from './officialAlerts';
import type {LiveWeather} from '../types';
import {resolveFacilityRegion,officialQueryDistrict} from './facilityRegionResolver';
import {linkedShelterAccessibility} from './shelterAccessibility';
import type {DatedShelterAccessibility} from '../domain/shelterAccessibility';
export type NationalFacility={id:string;name:string;address:string;province:string;district:string;regionCode?:string;roadAddress?:string;lotAddress?:string;lat:number;lng:number;capacity:number|null};
export type FacilitySnapshot={fetchedAt:string;totalCount:number;invalidCount:number;items:NationalFacility[]};
export function facilityProvince(item:NationalFacility){
 const r=resolveFacilityRegion(item);return r.status==='matched'?r.province:undefined;
}
export function facilityMatches(region:NationalQueryRegion,item:NationalFacility):boolean{
 const resolution=resolveFacilityRegion(item);
 if(resolution.status!=='matched'||resolution.province!==region.province)return false;
 if(!region.district)return true;
 const district=officialQueryDistrict(region.province,region.district);if(!district)return false;
 return resolution.level==='district'&&!!(resolution.district===district||resolution.district?.startsWith(district+' '));
}
export function facilitySummary(region:NationalQueryRegion,snapshot:FacilitySnapshot,now=Date.now()){
 const at=Date.parse(snapshot.fetchedAt);
 if(!Number.isFinite(at)||at>now+300000||!Array.isArray(snapshot.items)||!Number.isSafeInteger(snapshot.invalidCount)||snapshot.invalidCount<0||snapshot.totalCount!==snapshot.items.length+snapshot.invalidCount)throw Error('INVALID_FACILITY_SNAPSHOT');
 const seen=new Set<string>();for(const i of snapshot.items){if(!i.id||seen.has(i.id)||typeof i.name!=='string'||!i.name.trim()||typeof i.address!=='string'||typeof i.province!=='string'||!Number.isFinite(i.lat)||!Number.isFinite(i.lng)||i.lat<32||i.lat>39||i.lng<124||i.lng>132||i.capacity!==null&&(!Number.isFinite(i.capacity)||i.capacity<0))throw Error('INVALID_FACILITY_SNAPSHOT');seen.add(i.id);}
 // Resolve once per source row; count all matches but bound the display list.
 // No cross-request memoization can hide a mutated or newly invalid source row.
 let unmappedNationalCount=0,districtHeldCount=0,matchedCount=0;
 const items:Array<{id:string;name:string;address:string;capacity:number|null;lat:number;lng:number;accessibilityReference?:DatedShelterAccessibility}>=[];
 const targetDistrict=region.district?officialQueryDistrict(region.province,region.district):undefined;
 for(const i of snapshot.items){
  const resolution=resolveFacilityRegion(i);
  if(resolution.status!=='matched'){unmappedNationalCount++;continue;}
  if(resolution.level==='province'&&resolution.officialCode!=='3611000000')districtHeldCount++;
  if(resolution.province!==region.province)continue;
  if(region.district&&(!targetDistrict||resolution.level!=='district'||!(resolution.district===targetDistrict||resolution.district?.startsWith(targetDistrict+' '))))continue;
  matchedCount++;if(items.length<30){const accessibilityReference=linkedShelterAccessibility(i);items.push({id:i.id,name:i.name,address:i.address,capacity:i.capacity,lat:i.lat,lng:i.lng,...(accessibilityReference?{accessibilityReference}:{})});}
 }
 return {state:now-at>86400000?'stale':matchedCount?unmappedNationalCount||districtHeldCount?'partial':'received':'empty',unmappedNationalCount,districtHeldCount,fetchedAt:snapshot.fetchedAt,totalCount:snapshot.totalCount,validCount:snapshot.items.length,invalidCount:snapshot.invalidCount,matchedCount,scope:region.district?`${region.province} ${region.district} 공식 지역코드·주소 대조`:`${region.province} 공식 지역코드·주소 대조`,items,
 message:'등록 명단입니다. 현재 개방·출입구·접근 가능 여부·빈자리는 미확인입니다. 읍·면·동 선택 시에도 시·군·구 명단입니다. 공식 현존 코드와 변경 대조표로 연결하며, 코드와 주소가 충돌하면 보류합니다. 시설의 실제 경계 내 위치나 접근로는 별도 확인이 필요합니다. 0건은 시설 부재나 안전을 뜻하지 않습니다.'};
}
export function weatherState(w:LiveWeather|undefined,now=Date.now()){
 if(!w||!w.ok)return 'unlinked';const at=Date.parse(w.observedAt||'');
 if(!Number.isFinite(at)||at>now+300000||now-at>90*60000)return 'stale';return 'received';
}
export class NationalService {
 private cache=new Map<string,{at:number;value:LiveWeather}>();private pending=new Map<string,Promise<LiveWeather>>();
 constructor(private options:{weather?:(r:NationalQueryRegion)=>Promise<LiveWeather>;archive?:{code:string;state:string}[];facilities:()=>Promise<FacilitySnapshot>;alerts:OfficialAlerts;clock?:()=>number}){}
 async read(code:unknown){
  const region=queryRegion(code);if(!region)throw Error('INVALID_REGION_CODE');const now=(this.options.clock??Date.now)();
  const weather=async()=>{
   if(!this.options.weather){const found=this.options.archive?.find(r=>r.code===region.code&&r.state==='received');const value=found?{...found,ok:true} as unknown as LiveWeather:undefined;return {state:weatherState(value,now),mode:'archive',data:value??null,message:'저장된 실제 수신 표본입니다. 새 조회가 아니며 없는 지역을 다른 지역 값으로 채우지 않습니다.'};}
   try{let hit=this.cache.get(region.code);if(!hit||now-hit.at>300000){let p=this.pending.get(region.code);if(!p){p=this.options.weather(region);this.pending.set(region.code,p);}let value:LiveWeather;try{value=await p;}finally{if(this.pending.get(region.code)===p)this.pending.delete(region.code);}if(this.cache.size>=100)this.cache.delete(this.cache.keys().next().value!);hit={at:now,value};this.cache.set(region.code,hit);}return {state:weatherState(hit.value,now),mode:'live',data:hit.value,message:'기상 격자 대표 지점의 관측입니다. 시·군·구 전역의 침수 판정이 아닙니다.'};}
   catch{return {state:'error',mode:'live',data:null,message:'기상 수신 실패. 비가 오지 않는다는 뜻이 아닙니다.'};}
  };
  const [w,s,a]=await Promise.all([weather(),this.options.facilities().then(d=>facilitySummary(region,d,now)).catch(()=>({state:'unlinked',items:[],message:'검증된 시설 명단을 불러오지 못했습니다. 시설 부재를 뜻하지 않습니다.'})),this.options.alerts.read(region)]);
  return {region:{code:region.code,name:region.name,nx:region.nx,ny:region.ny},checkedAt:new Date(now).toISOString(),weather:w,shelters:s,alerts:a,warning:'빈 지도·자료 없음·위험도 낮음은 안전을 보장하지 않습니다. 휴대폰 재난문자와 현장 통제를 우선하세요.'};
 }
}
