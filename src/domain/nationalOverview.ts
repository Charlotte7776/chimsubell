import type {AIRiskAnalysis} from '../types';
import {canonicalProvince,queryRegions,regionAtReference,type NationalQueryRegion} from './nationalRegions';
import {observationTime} from './risk';

// These are query-point summaries, never province-wide flood/safety judgements.
// Only public catalogue representative coordinates are retained in the overview.
export type NationalObservation={region:NationalQueryRegion;rain:number|null;observedAt?:string;synthetic:boolean;score:number|null;level:AIRiskAnalysis['level'];scenarioAdvisory?:boolean};
// 11-01: 전국 자동 수집(AWS 정시 통계)은 다음 정시 몇 분 뒤에 갱신되므로 75분까지 유효로 본다.
export const NATIONAL_RAIN_FRESH_MS=75*60_000;
export const provinceShortName=(name:string)=>({서울특별시:'서울',부산광역시:'부산',대구광역시:'대구',인천광역시:'인천',대전광역시:'대전',울산광역시:'울산',세종특별자치시:'세종',경기도:'경기',강원특별자치도:'강원',충청북도:'충북',충청남도:'충남',경상북도:'경북',경상남도:'경남',전북특별자치도:'전북',전남광주통합특별시:'전남·광주',제주특별자치도:'제주'}[name]??name);
export function overviewRegion(point:{lat:number;lng:number;address?:string}):NationalQueryRegion|undefined{
 const exact=regionAtReference(point);
 const words=point.address?.trim().split(/\s+/)??[];
 const province=exact?.province??addressProvince(words[0]??'');
 // 11-24 전국 점검: 주소 "경기 수원시 장안구 …"의 둘째 말(수원시)만 봐서 구가 있는 시 39곳이 모두 지역을 못 찾았다 → "수원시장안구"로 붙여 본다.
 const joined=/시$/.test(words[1]??'')&&/구$/.test(words[2]??'')?words[1]+words[2]:'';
 const find=(d?:string)=>d?queryRegions.find(r=>r.province===province&&r.district===d&&!r.town):undefined;
 // No nearest-point inference of administrative identity.
 // 세종은 시·군·구 칸이 시 이름 자체("세종특별자치시 한솔동").
 if(!exact&&province==='세종특별자치시')return find('세종특별자치시');
 return exact?find(exact.district):find(joined)??find(words[1]);
}
// 카카오 주소의 시·도 이름(예전 이름 포함) → 목록 시·도. 2026 통합 시·도는 예전 이름도 받는다(주소 표기용, 재난문자 일치에는 쓰지 않음).
const MERGED_ADDRESS:Record<string,string>={광주:'전남광주통합특별시',광주광역시:'전남광주통합특별시',전남:'전남광주통합특별시',전라남도:'전남광주통합특별시'};
export const addressProvince=(name:string)=>MERGED_ADDRESS[name.trim()]??canonicalProvince(name);
export function observationIsCurrent(row:NationalObservation,now:number,synthetic:boolean,offline=false){
 if(row.synthetic!==synthetic||!Number.isFinite(row.rain)||row.rain===null||row.rain<0)return false;
 if(synthetic)return true;
 const at=observationTime(row.observedAt);
 return !offline&&Number.isFinite(at)&&at<=now&&now-at<=NATIONAL_RAIN_FRESH_MS;
}
// ---- 11-01 관제 P1: 서버 전국 상시 수집(/api/national/overview) 응답 ----
export interface LiveDistrictRain{code:string;name:string;province:string;district:string;lat:number;lng:number;rain60:number|null;rainHr1:number|null;stations:number;observedAt:string}
export interface LiveWarning{regionId?:string;regionUpName:string;regionName:string;issuedAt:string;effectiveAt:string;kind:string;level:string;command:string;endNote:string;sea:boolean}
export interface LiveAlertItem{id:string;issuedAt:string;text:string;regions:string[];step:string;kind:string;aiFlood?:{related:boolean;reason:string}}
export interface NationalLiveOverview{
 checkedAt:string;
 rain:{state:string;fetchedAt?:string;observedAt?:string;stationCount:number;matchedStations:number;districts:LiveDistrictRain[];message:string;code?:string};
 warnings:{state:string;fetchedAt?:string;items:LiveWarning[];message:string;code?:string};
 alerts:{state:string;fetchedAt?:string;items:LiveAlertItem[];totalCount?:number;message:string;code?:string};
}
export const RAIN_PIN_THRESHOLD_MM=10;
const str=(v:unknown)=>typeof v==='string'?v:'';
const rainOrNull=(v:unknown)=>v===null?null:typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000?v:undefined;
export function parseNationalLiveOverview(value:any):NationalLiveOverview{
 const bad=()=>{throw Error('NATIONAL_LIVE_INVALID');};
 if(!value||typeof value!=='object'||!value.rain||!value.warnings||!value.alerts||typeof value.checkedAt!=='string')bad();
 const districts:LiveDistrictRain[]=[];
 if(!Array.isArray(value.rain.districts)||value.rain.districts.length>1000)bad();
 for(const d of value.rain.districts){
  const region=d&&queryRegions.find(r=>r.code===d.code&&r.district&&!r.town);const rain60=rainOrNull(d?.rain60),rainHr1=rainOrNull(d?.rainHr1);
  if(!region||rain60===undefined||rainHr1===undefined||typeof d.observedAt!=='string'||!Number.isFinite(Date.parse(d.observedAt))||!Number.isSafeInteger(d.stations)||d.stations<1)bad();
  districts.push({code:region!.code,name:region!.name,province:region!.province,district:region!.district,lat:region!.lat,lng:region!.lng,rain60,rainHr1,stations:d.stations,observedAt:d.observedAt});
 }
 if(!Array.isArray(value.warnings.items)||value.warnings.items.length>2000||!Array.isArray(value.alerts.items)||value.alerts.items.length>1000)bad();
 const warnings:LiveWarning[]=value.warnings.items.map((w:any)=>{if(!w||!Number.isFinite(Date.parse(w.issuedAt)))bad();return {...(str(w.regionId)?{regionId:str(w.regionId)}:{}),regionUpName:str(w.regionUpName),regionName:str(w.regionName),issuedAt:w.issuedAt,effectiveAt:str(w.effectiveAt),kind:str(w.kind),level:str(w.level),command:str(w.command),endNote:str(w.endNote),sea:Boolean(w.sea)};});
 const alerts:LiveAlertItem[]=value.alerts.items.map((a:any)=>{if(!a||typeof a.text!=='string'||!Number.isFinite(Date.parse(a.issuedAt)))bad();return {id:String(a.id??''),issuedAt:a.issuedAt,text:a.text,regions:Array.isArray(a.regions)?a.regions.map(str):[],step:str(a.step),kind:str(a.kind),...(a.aiFlood&&typeof a.aiFlood.related==='boolean'?{aiFlood:{related:a.aiFlood.related,reason:str(a.aiFlood.reason).slice(0,60)}}:{})};});
 return {checkedAt:value.checkedAt,
  rain:{state:str(value.rain.state)||'error',fetchedAt:str(value.rain.fetchedAt)||undefined,observedAt:str(value.rain.observedAt)||undefined,stationCount:Number(value.rain.stationCount)||0,matchedStations:Number(value.rain.matchedStations)||0,districts,message:str(value.rain.message),code:str(value.rain.code)||undefined},
  warnings:{state:str(value.warnings.state)||'error',fetchedAt:str(value.warnings.fetchedAt)||undefined,items:warnings,message:str(value.warnings.message),code:str(value.warnings.code)||undefined},
  alerts:{state:str(value.alerts.state)||'error',fetchedAt:str(value.alerts.fetchedAt)||undefined,items:alerts,totalCount:Number.isFinite(value.alerts.totalCount)?value.alerts.totalCount:undefined,message:str(value.alerts.message),code:str(value.alerts.code)||undefined}};
}
// 수집 행 → 전국 화면 행. 점수·단계는 지역 조회 때만 생기므로 여기서는 만들지 않는다(판단 보류).
export function liveOverviewRows(districts:LiveDistrictRain[]):NationalObservation[]{
 const rows:NationalObservation[]=[];
 for(const d of districts){const rain=d.rain60??d.rainHr1;const region=queryRegions.find(r=>r.code===d.code);if(rain===null||!region)continue;rows.push({region,rain,observedAt:d.observedAt,synthetic:false,score:null,level:'판단 보류'});}
 return rows;
}
// 화면에서 직접 조회한 지역(점수 있음)과 같은 코드의 수집 행을 합친다.
// 11-24 Codex 점검: 예전에 조회한 지점값(0mm)이 최신 지역 집계(50mm)를 덮어 전국 화면에서 강한 비 지역이 빠졌다.
// → 강수는 지역 집계(여러 관측소 최대)를 그대로 쓰고, 조회 지점은 아직 유효할 때 점수·단계만 보탠다. 오래된 조회값은 버린다.
export function mergeOverviewRows(live:NationalObservation[],local:NationalObservation[],now=Date.now()){
 const byCode=new Map(live.map(r=>[r.region.code,r]));
 const out=new Map(live.map(r=>[r.region.code,r]));
 for(const l of local){
  const agg=byCode.get(l.region.code);
  const t=observationTime(l.observedAt),stale=!l.synthetic&&(!Number.isFinite(t)||now-t>NATIONAL_RAIN_FRESH_MS);
  if(!agg){if(!stale)out.set(l.region.code,l);continue;}
  // 11-24 검토: 조회 지점은 0mm·'안전'인데 지역 집계는 50mm면 "50mm · 안전"이 됐다 → 지점과 집계가 20mm 넘게 다르면 단계를 붙이지 않는다(판단 보류).
  const gap=Math.abs((agg.rain??0)-(l.rain??0));
  if(!stale&&gap<20)out.set(l.region.code,{...agg,score:l.score,level:l.level});
 }
 return [...out.values()];
}
export function topRainDistricts(districts:LiveDistrictRain[],now:number,limit=8){
 return districts.filter(d=>(d.rain60??d.rainHr1??0)>0&&Number.isFinite(Date.parse(d.observedAt))&&now-Date.parse(d.observedAt)<=NATIONAL_RAIN_FRESH_MS)
  .slice().sort((a,b)=>(b.rain60??b.rainHr1??0)-(a.rain60??a.rainHr1??0)||a.name.localeCompare(b.name,'ko')).slice(0,limit);
}
const warningRank=(w:LiveWarning)=>(w.kind.includes('호우')?0:w.kind.includes('태풍')?1:w.kind.includes('강풍')?2:3)*10+(w.level.includes('경보')?0:w.level.includes('주의')?1:2);
export function landWarnings(items:LiveWarning[]){return items.filter(w=>!w.sea).slice().sort((a,b)=>warningRank(a)-warningRank(b)||Date.parse(b.issuedAt)-Date.parse(a.issuedAt));}
export function seaWarningCount(items:LiveWarning[]){return items.filter(w=>w.sea).length;}
export function alertsByProvince(items:LiveAlertItem[]){
 const counts=new Map<string,number>();
 for(const a of items){const seen=new Set<string>();for(const r of a.regions){const p=canonicalProvince(r.trim().split(/\s+/)[0]??'');if(!p||seen.has(p))continue;seen.add(p);counts.set(p,(counts.get(p)??0)+1);}}
 return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko'));
}
export function priorityRainRegions(rows:NationalObservation[],{province='',now=Date.now(),synthetic=false,offline=false}={}){
 // 30 mm/h is the existing KMA "very strong rain" terminology threshold.
 // This is an overview filter, NOT an official heavy-rain warning criterion.
 const rank=(r:NationalObservation)=>r.level==='위험'?3:r.level==='경계'?2:r.level==='주의'?1:0;
 return rows.filter(r=>(!province||r.region.province===province)&&observationIsCurrent(r,now,synthetic,offline)&&((r.rain??0)>=30||(synthetic&&r.scenarioAdvisory===true)))
  .slice().sort((a,b)=>rank(b)-rank(a)||(b.score??-1)-(a.score??-1)||(b.rain??0)-(a.rain??0)||a.region.name.localeCompare(b.region.name,'ko'));
}
