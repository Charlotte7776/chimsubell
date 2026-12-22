// 11-01 관제 P1: 전국 상시 수집. 기상청 API허브 AWS 시간통계(awsh, 전국 1회 호출), AWS 지점정보(stn_inf),
// 특보현황(wrn_now_data)을 10분 캐시로 받아 시·군·구 대표 지점에 연결한다. 지점의 법정동코드 앞 5자리와
// 기상청 격자 지역코드 앞 5자리가 같을 때만 연결하며 가까운 점으로 추정하지 않는다. 결측(-99)은 0으로 바꾸지 않는다.
import {queryRegions,type NationalQueryRegion} from '../domain/nationalRegions';

export interface AwsStation{stn:string;lat:number;lng:number;name:string;lawId:string;districtCode:string;address:string}
export interface AwsReading{stn:string;observedAt:string;rainHr1:number|null;rain60Max:number|null}
export interface WeatherWarning{regionUp:string;regionUpName:string;regionId:string;regionName:string;issuedAt:string;effectiveAt:string;kind:string;level:string;command:string;endNote:string;sea:boolean}
export interface DistrictRain{code:string;name:string;province:string;district:string;lat:number;lng:number;rain60:number|null;rainHr1:number|null;stations:number;observedAt:string}
export type FeedState='received'|'stale'|'error'|'unlinked';
export interface NationalRainFeed{state:FeedState;fetchedAt?:string;observedAt?:string;stationCount:number;matchedStations:number;unmatchedStations:number;districts:DistrictRain[];message:string;code?:string}
export interface NationalWarningFeed{state:FeedState;fetchedAt?:string;items:WeatherWarning[];message:string;code?:string}

export const KMA_HUB='https://apihub.kma.go.kr/api/typ01/url/';
export const NATIONAL_LIVE_POLICY={rainCacheMs:10*60_000,warningCacheMs:10*60_000,stationCacheMs:24*3600_000,failureHoldMs:2*60_000,timeoutMs:40_000,maxBytes:4_000_000,staleAfterMs:75*60_000} as const;

const kstStamp=(ms:number)=>new Date(ms+9*3600_000).toISOString().slice(0,16).replace(/[-T:]/g,'');
export function kstTimeToIso(stamp:string){
 const m=/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(stamp.trim());if(!m)return null;
 const t=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5])-9*3600_000;
 return Number.isFinite(t)&&new Date(t+9*3600_000).toISOString().slice(0,16).replace(/[-T:]/g,'')===m[0]?new Date(t).toISOString():null;
}
// 정시 통계는 다음 정시 몇 분 뒤에 나온다. 현재 정시를 먼저 요청하고 비어 있으면 한 시간 전을 요청한다.
export function awsHourCandidates(now:number){const hour=Math.floor(now/3600_000)*3600_000;return [kstStamp(hour),kstStamp(hour-3600_000)];}
const dataLines=(text:string)=>text.split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
const rainValue=(raw:string)=>{const v=Number(raw);return Number.isFinite(v)&&v>=0&&v<=1000?v:null;};

export function parseAwsStations(text:string):AwsStation[]{
 const out:AwsStation[]=[];const seen=new Set<string>();
 for(const line of dataLines(text)){
  const t=line.split(/\s+/);if(t.length<12||!/^\d+$/.test(t[0]))continue;
  const lng=Number(t[1]),lat=Number(t[2]);if(!(lat>=32&&lat<=39&&lng>=124&&lng<=132))continue;
  const lawIndex=t.findIndex((x,i)=>i>=8&&/^\d{10}$/.test(x));if(lawIndex<0||seen.has(t[0]))continue;
  seen.add(t[0]);
  out.push({stn:t[0],lat,lng,name:t[8],lawId:t[lawIndex],districtCode:t[lawIndex].slice(0,5),address:t.slice(lawIndex+2).join(' ')});
 }
 return out;
}
export function parseAwsHourly(text:string){
 const readings:AwsReading[]=[];const seen=new Set<string>();let observedAt:string|undefined;
 for(const line of dataLines(text)){
  const t=line.split(/\s+/);if(t.length<14||!/^\d{12}$/.test(t[0])||!/^\d+$/.test(t[1])||seen.has(t[1]))continue;
  const iso=kstTimeToIso(t[0]);if(!iso)continue;observedAt??=iso;if(iso!==observedAt)continue;
  seen.add(t[1]);readings.push({stn:t[1],observedAt:iso,rainHr1:rainValue(t[6]),rain60Max:rainValue(t[8])});
 }
 return {observedAt,readings};
}
export function parseWarnings(text:string):WeatherWarning[]{
 const out:WeatherWarning[]=[];
 for(const line of dataLines(text)){
  const t=line.split(',').map(s=>s.trim());if(t.length<9||!/^[A-Z]\d+/.test(t[0]))continue;
  const issuedAt=kstTimeToIso(t[4]),effectiveAt=kstTimeToIso(t[5]);if(!issuedAt||!effectiveAt)continue;
  const regionName=t[3].replace(/\s+/g,' ');
  out.push({regionUp:t[0],regionUpName:t[1],regionId:t[2],regionName,issuedAt,effectiveAt,kind:t[6],level:t[7],command:t[8],endNote:(t[9]??'').replace(/=+$/,'').trim(),sea:/해상|바다/.test(regionName+t[1])});
 }
 return out;
}
export const districtRegions=():NationalQueryRegion[]=>queryRegions.filter(r=>r.district&&!r.town);
export function aggregateDistrictRain(stations:AwsStation[],readings:AwsReading[]){
 const byStn=new Map(stations.map(s=>[s.stn,s]));const byDistrict=new Map<string,AwsReading[]>();let matched=0,unmatched=0;
 for(const r of readings){const s=byStn.get(r.stn);if(!s){unmatched++;continue;}matched++;const list=byDistrict.get(s.districtCode)??[];list.push(r);byDistrict.set(s.districtCode,list);}
 const districts:DistrictRain[]=[];
 for(const region of districtRegions()){
  const list=byDistrict.get(region.code.slice(0,5));if(!list)continue;
  const valid=list.filter(r=>r.rain60Max!==null||r.rainHr1!==null);if(!valid.length)continue;
  const max=(pick:(r:AwsReading)=>number|null)=>{const v=valid.map(pick).filter((x):x is number=>x!==null);return v.length?Math.max(...v):null;};
  districts.push({code:region.code,name:region.name,province:region.province,district:region.district,lat:region.lat,lng:region.lng,rain60:max(r=>r.rain60Max),rainHr1:max(r=>r.rainHr1),stations:valid.length,observedAt:valid[0].observedAt});
 }
 return {districts,matchedStations:matched,unmatchedStations:unmatched};
}
// 11-29 사용자 요청: 관제 '현재 강수'를 누르면 최근 12시간 강수 변화. 전국 AWS 정시 통계를 시·군·구(법정동 앞 5자리)별
// 최대 1시간 강수로 시간마다 모아 둔다. 빈 시각은 tm 요청으로 한 번 채운다. 결측은 0으로 바꾸지 않는다(null).
export interface RainHistoryPoint{at:string;rain:number|null;stations:number}
export interface RainHistory{state:'received'|'partial'|'error'|'unlinked';code:string;hours:number;points:RainHistoryPoint[];message:string}
export const RAIN_HISTORY_HOURS=12;
export function districtHourly(stations:AwsStation[],readings:AwsReading[]):Record<string,{rain:number|null;stations:number}>{
 const byStn=new Map(stations.map(s=>[s.stn,s]));const out:Record<string,{rain:number|null;stations:number}>={};
 for(const r of readings){const s=byStn.get(r.stn);if(!s||r.rainHr1===null)continue;const cur=out[s.districtCode]??{rain:null,stations:0};out[s.districtCode]={rain:cur.rain===null?r.rainHr1:Math.max(cur.rain,r.rainHr1),stations:cur.stations+1};}
 return out;
}
/** 마지막 정시부터 거꾸로 hours개(오래된 순). latestAt이 없으면 지금보다 한 시간 앞 정시. */
export function historyHours(now:number,latestAt?:string,hours=RAIN_HISTORY_HOURS):string[]{
 const latest=Date.parse(latestAt??'');const end=Number.isFinite(latest)&&latest<=now+300_000&&now-latest<3*3600_000?Math.floor(latest/3600_000)*3600_000:Math.floor(now/3600_000)*3600_000-3600_000;
 return Array.from({length:hours},(_,i)=>new Date(end-(hours-1-i)*3600_000).toISOString());
}
/** 정시 자료가 아직 다 안 들어온 응답인가: 지점 목록의 절반 미만(실제로는 730지점 안팎이 한 번에 온다). */
export const isPartialHour=(stations:AwsStation[],readings:AwsReading[])=>readings.length<stations.length/2;
export function rainFeedState(observedAt:string|undefined,now:number):FeedState{
 const at=Date.parse(observedAt??'');return Number.isFinite(at)&&at<=now+300_000&&now-at<=NATIONAL_LIVE_POLICY.staleAfterMs?'received':'stale';
}
type Fetcher=typeof fetch;
export class NationalLiveFeed{
 private stations?:{at:number;value:AwsStation[]};private rain?:{at:number;value:NationalRainFeed};private warnings?:{at:number;value:NationalWarningFeed};
 private failures=new Map<string,{at:number;code:string}>();private pending=new Map<string,Promise<unknown>>();
 // minStations: 전국 지점 목록이 비정상적으로 짧으면(부분 응답) 쓰지 않는다. 실제 AWS는 700지점 안팎.
 // 시각(ISO 정시) → 시·군·구 앞 5자리 → 최대 1시간 강수. 24시간 넘은 것은 버린다. historyPath가 있으면 재시작해도 남긴다.
 private hourly=new Map<string,Record<string,{rain:number|null;stations:number}>>();private hourlyLoaded=false;
 constructor(private options:{key:()=>string|undefined;reserve:(provider:'aws'|'warning'|'stations')=>Promise<void>;fetcher?:Fetcher;clock?:()=>number;minStations?:number;historyPath?:string}){}
 private now(){return (this.options.clock??Date.now)();}
 private async loadHourly(){
  if(this.hourlyLoaded)return;this.hourlyLoaded=true;if(!this.options.historyPath)return;
  try{const {readFile}=await import('node:fs/promises');const data=JSON.parse(await readFile(this.options.historyPath,'utf8'));
   if(data&&typeof data==='object')for(const [at,v] of Object.entries(data))if(Number.isFinite(Date.parse(at))&&v&&typeof v==='object')this.hourly.set(at,v as Record<string,{rain:number|null;stations:number}>);}catch{/* 없거나 깨졌으면 새로 모은다 */}
 }
 private async recordHour(at:string,stations:AwsStation[],readings:AwsReading[]){
  await this.loadHourly();const now=this.now();
  this.hourly.set(at,districtHourly(stations,readings));
  for(const k of [...this.hourly.keys()])if(now-Date.parse(k)>24*3600_000)this.hourly.delete(k);
  if(this.options.historyPath){try{const {mkdir,writeFile,rename}=await import('node:fs/promises');const {dirname}=await import('node:path');await mkdir(dirname(this.options.historyPath),{recursive:true});await writeFile(this.options.historyPath+'.tmp',JSON.stringify(Object.fromEntries(this.hourly)));await rename(this.options.historyPath+'.tmp',this.options.historyPath);}catch{/* 기록 실패는 화면 표시에 영향 없음 */}}
 }
 async readRainHistory(code5:string):Promise<RainHistory>{
  const hours=RAIN_HISTORY_HOURS;
  if(!/^\d{5}$/.test(code5))return {state:'error',code:code5,hours,points:[],message:'시·군·구 코드를 확인할 수 없습니다.'};
  if(!this.options.key()?.trim())return {state:'unlinked',code:code5,hours,points:[],message:'기상청 API허브 인증키가 없어 강수 기록을 수집하지 않습니다.'};
  await this.loadHourly();
  const latest=await this.readRain().catch(()=>undefined);const now=this.now();
  const slots=historyHours(now,latest?.observedAt,hours);
  const missing=slots.filter(at=>!this.hourly.has(at));
  if(missing.length)await this.shared('history:'+missing.join(','),async()=>{
   const stations=await this.loadStations(now).catch(()=>undefined);if(!stations)return;
   await Promise.allSettled(missing.map(async at=>{
    // 실패한 시각은 30분 동안 다시 묻지 않는다(하루 호출 상한 보호).
    const failed=this.failures.get('hour:'+at);if(failed&&now-failed.at<30*60_000)return;
    try{const p=parseAwsHourly(await this.text('awsh.php',{var:'RN',tm:kstStamp(Date.parse(at)),help:'0'},'aws'));
     if(p.observedAt===at&&p.readings.length)await this.recordHour(at,stations,p.readings);else throw Error('NATIONAL_NO_ROWS');}
    catch(e){this.failures.set('hour:'+at,{at:now,code:this.safeCode(e)});}
   }));
  });
  const points=slots.map(at=>{const v=this.hourly.get(at)?.[code5];return {at,rain:v?v.rain:null,stations:v?v.stations:0};});
  const have=slots.filter(at=>this.hourly.has(at)).length;const noStation=have>0&&points.every(p=>p.stations===0);
  return {state:have===slots.length?'received':have?'partial':'error',code:code5,hours,points,
   message:noStation?'이 시·군·구 안에 AWS 지점 자료가 없어 강수 변화를 확인할 수 없습니다. 비가 없다는 뜻이 아닙니다.':have===slots.length?'기상청 AWS 정시 1시간 강수 · 시·군·구 안 지점 중 최대값':have?'일부 시각은 기상청에서 받지 못했습니다(빈칸 = 미확인, 0이 아님).':'강수 기록을 받지 못했습니다. 비가 없다는 뜻이 아닙니다.'};
 }
 private async text(path:string,params:Record<string,string>,provider:'aws'|'warning'|'stations'){
  const key=this.options.key()?.trim();if(!key)throw Error('NATIONAL_AUTH_REQUIRED');
  await this.options.reserve(provider);
  const u=new URL(KMA_HUB+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);u.searchParams.set('authKey',key);
  const r=await(this.options.fetcher??fetch)(u,{signal:AbortSignal.timeout(NATIONAL_LIVE_POLICY.timeoutMs),redirect:'error'});
  if(r.status===403)throw Error('NATIONAL_API_NOT_GRANTED');if(!r.ok)throw Error('NATIONAL_HTTP_'+r.status);
  const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length>NATIONAL_LIVE_POLICY.maxBytes)throw Error('NATIONAL_SIZE');
  let text:string;try{text=new TextDecoder('euc-kr').decode(bytes);}catch{text=new TextDecoder().decode(bytes);}
  if(/"status"\s*:\s*403/.test(text))throw Error('NATIONAL_API_NOT_GRANTED');
  if(!text.includes('#START7777'))throw Error('NATIONAL_INVALID_PAYLOAD');
  return text;
 }
 private shared<T>(name:string,run:()=>Promise<T>):Promise<T>{let p=this.pending.get(name) as Promise<T>|undefined;if(!p){p=run().finally(()=>{this.pending.delete(name);});this.pending.set(name,p);}return p;}
 private safeCode(e:unknown){return e instanceof Error&&/^NATIONAL_[A-Z0-9_]+$/.test(e.message)?e.message:'NATIONAL_FETCH_FAILED';}
 private holding(name:string,now:number){const f=this.failures.get(name);return f&&now-f.at<NATIONAL_LIVE_POLICY.failureHoldMs?f.code:undefined;}
 /** 11-23 기상청 API허브가 tm(시각)을 붙인 요청에만 30초 뒤 504를 돌려주는 일이 있었다(운영 측정, tm 없이는 0.2초·최신 자료).
  *  "지금" 자료이므로 tm 없이 먼저 받고, 실패하면 tm을 붙여 한 번 더 받는다. */
 private async nowFirst(path:string,params:Record<string,string>,tm:string,source:'aws'|'warning'|'stations'){
  try{return await this.text(path,params,source);}catch{return this.text(path,{...params,tm},source);}
 }
 private async loadStations(now:number){
  if(this.stations&&now-this.stations.at<NATIONAL_LIVE_POLICY.stationCacheMs)return this.stations.value;
  const held=this.holding('stations',now);if(held){if(this.stations)return this.stations.value;throw Error(held);}
  try{const list=parseAwsStations(await this.nowFirst('stn_inf.php',{inf:'AWS',stn:'0',help:'1'},kstStamp(now),'stations'));if(list.length<(this.options.minStations??100))throw Error('NATIONAL_INVALID_PAYLOAD');this.stations={at:now,value:list};this.failures.delete('stations');return list;}
  catch(e){this.failures.set('stations',{at:now,code:this.safeCode(e)});if(this.stations)return this.stations.value;throw e;}
 }
 async readRain():Promise<NationalRainFeed>{
  const now=this.now();if(!this.options.key()?.trim())return {state:'unlinked',stationCount:0,matchedStations:0,unmatchedStations:0,districts:[],code:'NATIONAL_AUTH_REQUIRED',message:'기상청 API허브 인증키가 없어 전국 강수를 수집하지 않습니다.'};
  if(this.rain&&now-this.rain.at<NATIONAL_LIVE_POLICY.rainCacheMs)return {...this.rain.value,state:this.rain.value.state==='error'?'error':rainFeedState(this.rain.value.observedAt,now)};
  const held=this.holding('rain',now);
  if(held)return this.rain?{...this.rain.value,state:rainFeedState(this.rain.value.observedAt,now),code:held,message:'전국 강수 갱신 실패 · 마지막 성공 자료를 표시합니다. 비가 없다는 뜻이 아닙니다.'}:{state:'error',stationCount:0,matchedStations:0,unmatchedStations:0,districts:[],code:held,message:'전국 강수 수신 실패 · 미확인. 비가 없다는 뜻이 아닙니다.'};
  // 11-30 운영 측정: 기상청 응답이 늦으면 캐시가 끝난 뒤 첫 화면이 최대 80초(40초×2) 기다렸다.
  // 한 번이라도 결과(성공·실패)가 있으면 그 결과를 바로 돌려주고 갱신은 뒤에서 한다. 첫 요청(서버 시작 예열)만 기다린다.
  if(this.rain||this.failures.has('rain')){
   void this.refreshRain(now).catch(()=>{});
   const last=this.failures.get('rain');
   return this.rain?{...this.rain.value,state:this.rain.value.state==='error'?'error':rainFeedState(this.rain.value.observedAt,now)}:{state:'error',stationCount:0,matchedStations:0,unmatchedStations:0,districts:[],code:last?.code??'NATIONAL_FETCH_FAILED',message:'전국 강수 수신 실패 · 다시 받는 중입니다. 미확인이며 비가 없다는 뜻이 아닙니다.'};
  }
  return this.refreshRain(now);
 }
 private refreshRain(now:number):Promise<NationalRainFeed>{
  return this.shared('rain',async()=>{
   try{
    const stations=await this.loadStations(now);let parsed:ReturnType<typeof parseAwsHourly>|undefined;
    // 11-23 tm 없이(최신 정시) 먼저, 비거나 실패하면 이번 정시·한 시간 전을 차례로.
    try{const latest=parseAwsHourly(await this.text('awsh.php',{var:'RN',help:'0'},'aws'));if(latest.readings.length)parsed=latest;}catch{/* 아래 tm 요청으로 */}
    if(!parsed)for(const tm of awsHourCandidates(now)){const p=parseAwsHourly(await this.text('awsh.php',{var:'RN',tm,help:'0'},'aws'));if(p.readings.length){parsed=p;break;}}
    if(!parsed||!parsed.observedAt)throw Error('NATIONAL_NO_ROWS');
    // 12-10 운영 관측: 정시 직후(20:07) 새 정시에 1지점만 들어온 응답을 '정상'으로 10분 동안 써서 전국 지도가 비었다.
    // 지점이 절반도 안 들어왔으면 직전 정시 자료를 그대로 두고 2분 뒤 다시 받는다. 직전 자료가 없거나 오래됐으면 한 시간 전 정시를 요청한다.
    const first=parsed;
    if(isPartialHour(stations,parsed.readings)){
     if(this.rain&&this.rain.value.state!=='error'&&rainFeedState(this.rain.value.observedAt,now)==='received'){
      const value={...this.rain.value,message:'새 정시 자료가 아직 일부만 들어와 직전 정시 자료를 표시합니다. 비가 없다는 뜻이 아닙니다.'};
      this.rain={at:now-NATIONAL_LIVE_POLICY.rainCacheMs+NATIONAL_LIVE_POLICY.failureHoldMs,value};this.failures.delete('rain');return value;
     }
     try{const before=parseAwsHourly(await this.text('awsh.php',{var:'RN',tm:kstStamp(Date.parse(parsed.observedAt)-3600_000),help:'0'},'aws'));if(before.observedAt&&before.readings.length>parsed.readings.length)parsed=before;}catch{/* 받은 일부라도 쓴다 */}
    }
    const partial=isPartialHour(stations,parsed.readings),observedAt=parsed.observedAt!;
    const agg=aggregateDistrictRain(stations,parsed.readings);const fetchedAt=new Date(this.now()).toISOString();
    if(!partial)await this.recordHour(observedAt,stations,parsed.readings);
    const value:NationalRainFeed={state:rainFeedState(observedAt,now),fetchedAt,observedAt,stationCount:parsed.readings.length,matchedStations:agg.matchedStations,unmatchedStations:agg.unmatchedStations,districts:agg.districts,message:'기상청 AWS 정시 통계 · 시·군·구 안 지점 중 최대 60분 강수. 지역 전체 강수·침수 판정이 아니며 지점이 없는 시·군·구는 미확인입니다.'};
    // 새 정시가 덜 들어와 한 시간 전 자료나 일부 자료를 쓴 때도 2분 뒤 다시 받는다.
    const settled=!partial&&parsed===first;
    this.rain={at:settled?now:now-NATIONAL_LIVE_POLICY.rainCacheMs+NATIONAL_LIVE_POLICY.failureHoldMs,value};this.failures.delete('rain');return value;
   }catch(e){const code=this.safeCode(e);this.failures.set('rain',{at:now,code});
    if(this.rain)return {...this.rain.value,state:rainFeedState(this.rain.value.observedAt,now),code,message:'전국 강수 갱신 실패 · 마지막 성공 자료를 표시합니다. 비가 없다는 뜻이 아닙니다.'};
    return {state:'error',stationCount:0,matchedStations:0,unmatchedStations:0,districts:[],code,message:code==='NATIONAL_API_NOT_GRANTED'?'기상청 API허브에서 AWS 시간통계·지점정보 API 활용신청이 필요합니다.':'전국 강수 수신 실패 · 미확인. 비가 없다는 뜻이 아닙니다.'};}
  });
 }
 async readWarnings():Promise<NationalWarningFeed>{
  const now=this.now();if(!this.options.key()?.trim())return {state:'unlinked',items:[],code:'NATIONAL_AUTH_REQUIRED',message:'기상청 API허브 인증키가 없어 특보 현황을 수집하지 않습니다.'};
  if(this.warnings&&now-this.warnings.at<NATIONAL_LIVE_POLICY.warningCacheMs)return this.warnings.value;
  const held=this.holding('warnings',now);
  if(held)return this.warnings?{...this.warnings.value,state:'stale',code:held,message:'특보 현황 갱신 실패 · 마지막 성공 자료입니다. 현재 발령 여부는 미확인입니다.'}:{state:'error',items:[],code:held,message:'특보 현황 수신 실패 · 발령 여부 미확인.'};
  // 11-30 운영 측정: 특보 API가 40초×2 시간 초과로 실패하는 동안 2분마다 첫 화면이 80초 멈췄다 → 지난 결과를 바로, 갱신은 뒤에서.
  if(this.warnings||this.failures.has('warnings')){
   void this.refreshWarnings(now).catch(()=>{});
   const last=this.failures.get('warnings');
   if(this.warnings)return now-this.warnings.at<2*NATIONAL_LIVE_POLICY.warningCacheMs&&!last?this.warnings.value:{...this.warnings.value,state:'stale',message:'특보 현황 갱신 중 · 마지막 성공 자료입니다. 현재 발령 여부는 미확인입니다.'};
   return {state:'error',items:[],code:last?.code??'NATIONAL_FETCH_FAILED',message:last?.code==='NATIONAL_API_NOT_GRANTED'?'기상청 API허브에서 특보현황 API 활용신청이 필요합니다.':'특보 현황 수신 실패 · 다시 받는 중 · 발령 여부 미확인.'};
  }
  return this.refreshWarnings(now);
 }
 private refreshWarnings(now:number):Promise<NationalWarningFeed>{
  return this.shared('warnings',async()=>{
   try{const items=parseWarnings(await this.nowFirst('wrn_now_data.php',{fe:'f',disp:'0',help:'1'},kstStamp(now),'warning'));
    const value:NationalWarningFeed={state:'received',fetchedAt:new Date(this.now()).toISOString(),items,message:'기상청 발효 중 특보(발표시각 기준). 0건이어도 비가 없거나 안전하다는 뜻이 아닙니다.'};
    this.warnings={at:now,value};this.failures.delete('warnings');return value;}
   catch(e){const code=this.safeCode(e);this.failures.set('warnings',{at:now,code});
    if(this.warnings)return {...this.warnings.value,state:'stale',code,message:'특보 현황 갱신 실패 · 마지막 성공 자료입니다. 현재 발령 여부는 미확인입니다.'};
    return {state:'error',items:[],code,message:code==='NATIONAL_API_NOT_GRANTED'?'기상청 API허브에서 특보현황 API 활용신청이 필요합니다.':'특보 현황 수신 실패 · 발령 여부 미확인.'};}
  });
 }
}
