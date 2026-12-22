import {canonicalProvince,regionScope,splitDistrict,type NationalQueryRegion} from '../domain/nationalRegions';
export interface OfficialMessage {id:string;issuedAt:string;text:string;regions:string[];step:string;kind:string;places?:import('./alertPlaces').AlertPlace[];easy?:import('../domain/easyAlert').EasyAlert;aiFlood?:import('./alertPlaces').AlertAiFlood}
export interface OfficialMessages {state:'unlinked'|'error'|'partial'|'received'|'stale';source:string;fetchedAt?:string;items:OfficialMessage[];totalCount?:number;message:string;code?:string;unmatchedCount?:number}
const source='행정안전부 긴급재난문자';
export const ALERT_ENDPOINT='https://www.safetydata.go.kr/V2/api/DSSP-IF-00247';
// 11-10: 기관 일일 호출 한도(resultCode 22)를 매일 넘겨 수신이 끊겼다. 캐시는 15분, 오래됨 판정은 캐시+5분,
// 한도 초과 응답을 받으면 다음 날 00:05(KST)까지 호출하지 않는다(재시도해도 실패만 받고 한도를 더 쓴다).
export const ALERT_POLICY={cacheMs:15*60000,failureHoldMs:5*60000,staleMs:20*60000,quotaCode:'ALERT_API_RESULT_22'};
export function nextKstQuotaReset(now:number){
  const kst=new Date(now+9*3600000);kst.setUTCHours(24,5,0,0);return kst.getTime()-9*3600000;
}
type AlertSnapshot={page:ReturnType<typeof parseAlertPage>;at:string};
export interface AlertSnapshotStore {load():AlertSnapshot|undefined;save(snapshot:AlertSnapshot):void}
const kstClock=(iso:string)=>new Date(iso).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'});
const fallbackMessage=(at:string)=>`최근 정상 수신(${kstClock(at)}) 이후 새 수신이 없습니다. 현재 발령 여부는 휴대폰 재난문자와 공식 안내로 확인하세요.`;
export function alertRegionMatch(target:NationalQueryRegion,name:string):boolean {
  const parts=name.trim().replace(/\s+/g,' ').split(' ').filter(Boolean);
  if(parts[0]==='전국')return parts.length===1||(parts.length===2&&parts[1]==='전체');
  if(canonicalProvince(parts[0]??'')!==target.province)return false;
  const all=parts.indexOf('전체');
  if(all>=0&&all!==parts.length-1)return false;
  // 11-24: "수원시 장안구"·"수원시"(구가 있는 시) ↔ 목록 "수원시장안구" — 시·구 두 단계로 나눠 비교.
  const named=parts.slice(1,all<0?undefined:all).flatMap(splitDistrict),selected=regionScope(target);
  // A province query includes its child messages; a town also receives parent-wide messages.
  return named.slice(0,Math.min(named.length,selected.length)).every((p,i)=>p===selected[i]);
}
export function alertRequest(key:string,now:number,pageNo=1){
  if(!Number.isFinite(now)||!Number.isSafeInteger(pageNo)||pageNo<1||pageNo>3)throw Error('ALERT_INVALID_REQUEST');
  const u=new URL(ALERT_ENDPOINT);u.searchParams.set('serviceKey',key);u.searchParams.set('pageNo',String(pageNo));u.searchParams.set('numOfRows','100');
  u.searchParams.set('returnType','json');u.searchParams.set('crtDt',new Date(now-86400000+32400000).toISOString().slice(0,10).replaceAll('-',''));return u;
}
function alertTime(raw:unknown,now:number){
 if(typeof raw!=='string')throw Error('ALERT_INVALID_TIME');
 // The official downloadable CSV uses YYYY/MM/DD; normalize separators only.
 const normalized=/^\d{4}\/\d\d\/\d\d[ T]/.test(raw)?raw.slice(0,10).replaceAll('/','-')+raw.slice(10):raw;
 const m=/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?(Z|[+-]\d\d:\d\d)?$/.exec(normalized);
 if(!m)throw Error('ALERT_INVALID_TIME');
 const wall=m[1]+'T'+m[2],zone=m[4]??'+09:00',local=wall+(m[3]?'.'+m[3]:'')+zone,time=Date.parse(local);
 const offset=zone==='Z'?0:(zone[0]==='-'?-1:1)*(Number(zone.slice(1,3))*60+Number(zone.slice(4,6)));
 if(!Number.isFinite(time)||!Number.isFinite(offset)||Math.abs(offset)>14*60||new Date(time+offset*60000).toISOString().slice(0,19)!==wall||time>now+300000)throw Error('ALERT_INVALID_TIME');
 return time;
}
export function parseAlertPage(payload:any,now=Date.now()) {
  if(String(payload?.header?.resultCode)!=='00'){const code=String(payload?.header?.resultCode);throw Error(/^\d{1,3}$/.test(code)?'ALERT_API_RESULT_'+code:'ALERT_API_RESULT');}
  if(!['number','string'].includes(typeof payload.totalCount)||String(payload.totalCount).trim()==='')throw Error('ALERT_INVALID_PAGE');
  const total=Number(payload.totalCount);
  if(!Number.isSafeInteger(total)||total<0||!Array.isArray(payload.body)||payload.body.length>1000||total<payload.body.length||(total>0&&!payload.body.length))throw Error('ALERT_INVALID_PAGE');
  const items:OfficialMessage[]=[];const ids=new Set<string>();
  for(const r of payload.body){
    if(!r||typeof r!=='object')throw Error('ALERT_INVALID_RECORD');
    if(typeof r.SN==='number'&&!Number.isSafeInteger(r.SN))throw Error('ALERT_INVALID_ID');
    const id=String(r.SN??''); const time=alertTime(r.CRT_DT,now);
    if(!/^\d+$/.test(id)||ids.has(id)||!Number.isFinite(time)||time>now+300000||typeof r.MSG_CN!=='string'||!r.MSG_CN.trim()||r.MSG_CN.length>8000||typeof r.RCPTN_RGN_NM!=='string'||!r.RCPTN_RGN_NM.trim())throw Error('ALERT_INVALID_RECORD');
    ids.add(id);items.push({id,issuedAt:new Date(time).toISOString(),text:r.MSG_CN,regions:r.RCPTN_RGN_NM.split(/[,;\n]/).map((v:string)=>v.trim()).filter(Boolean),step:String(r.EMRG_STEP_NM??''),kind:String(r.DST_SE_NM??'')});
  }
  return {totalCount:total,items};
}
export function selectOfficialMessages(page:ReturnType<typeof parseAlertPage>,region:NationalQueryRegion,fetchedAt:string,now=Date.now()):OfficialMessages {
  const at=Date.parse(fetchedAt),stale=!Number.isFinite(at)||now-at>ALERT_POLICY.staleMs||at>now+300000;
  const recent=page.items.filter(m=>now-Date.parse(m.issuedAt)<=86400000);
  const items=recent.filter(m=>m.regions.some(n=>alertRegionMatch(region,n)));
  const incomplete=page.totalCount>page.items.length;
  return {state:stale?'stale':incomplete?'partial':'received',source,fetchedAt,items,totalCount:page.totalCount,
    unmatchedCount:recent.length-items.length,
    message:stale?'수신 기록이 오래됐습니다. 현재 발령 여부를 판단하지 않습니다.':incomplete?'최근 조회 페이지 중 지역명이 일치한 문자만 표시합니다. 전체 이력·발령 여부 확인은 불완전합니다.':'조회한 자료에서 지역명이 일치한 문자입니다. 0건이어도 안전이나 대피명령 해제를 뜻하지 않습니다.'};
}
export class OfficialAlerts {
  private failure?:{until:number;code:string};
  private cache?:AlertSnapshot;private pending?:Promise<AlertSnapshot>;
  constructor(private options:{key:()=>string|undefined;reserve?:()=>Promise<void>;fetcher?:typeof fetch;clock?:()=>number;store?:AlertSnapshotStore}){
    try{const saved=options.store?.load();if(saved&&Array.isArray(saved.page?.items)&&Number.isFinite(Date.parse(saved.at)))this.cache=saved;}catch{/* 저장본이 없거나 깨졌으면 새로 받는다 */}
  }
  // 관제 전국 피드: 지역 필터 없이 최근 24시간 전체(지역 조회와 같은 15분 캐시).
  async readAll():Promise<OfficialMessages>{
    const key=this.options.key()?.trim(),now=(this.options.clock??Date.now)();
    if(!key)return {state:'unlinked',source,items:[],code:'ALERT_AUTH_REQUIRED',message:'재난문자 전용 이용 권한·인증을 확인해야 합니다.'};
    try{
      const {page,at,failCode}=await this.load(key,now);const recent=page.items.filter(m=>now-Date.parse(m.issuedAt)<=86400000);
      const stale=!!failCode||now-Date.parse(at)>ALERT_POLICY.staleMs;
      return {state:stale?'stale':page.totalCount>page.items.length?'partial':'received',source,fetchedAt:at,items:recent,totalCount:page.totalCount,unmatchedCount:0,code:failCode,
        message:failCode?fallbackMessage(at):stale?'수신 기록이 오래됐습니다.':'행정안전부 전국 긴급재난문자 최근 24시간. 0건이어도 안전을 뜻하지 않습니다.'};
    }catch(e){return {state:'error',source,items:[],code:e instanceof Error&&/^ALERT_[A-Z0-9_]+$/.test(e.message)?e.message:'ALERT_FETCH_FAILED',message:'재난문자 수신 실패 · 발령 여부 미확인.'};}
  }
  // 실패해도 마지막 정상 수신본이 있으면 그것을 failCode와 함께 돌려준다(화면은 '오래됨'으로 표시).
  private async load(key:string,now:number):Promise<AlertSnapshot&{failCode?:string}>{
      if(this.failure&&now<this.failure.until){if(this.cache)return {...this.cache,failCode:this.failure.code};throw Error(this.failure.code);}
      if(!this.cache||now-Date.parse(this.cache.at)>ALERT_POLICY.cacheMs){
        if(!this.pending)this.pending=(async()=>{await this.options.reserve?.();
          const u=alertRequest(key,now);
          const r=await(this.options.fetcher??fetch)(u,{signal:AbortSignal.timeout(15000),redirect:'error'});if(!r.ok)throw Error('ALERT_HTTP_'+r.status);
          const text=await r.text();if(text.length>2000000)throw Error('ALERT_SIZE');
          if(text.trim().startsWith('<')){const c=text.match(/<(?:returnReasonCode|resultCode)>(\d+)<\//)?.[1];throw Error(c?'ALERT_AUTH_'+c:'ALERT_XML_ERROR');}
          const page=parseAlertPage(JSON.parse(text),now);return {page,at:new Date((this.options.clock??Date.now)()).toISOString()};
        })().finally(()=>{this.pending=undefined;});
        try{this.cache=await this.pending;}
        catch(e){const safe=e instanceof Error&&/^ALERT_[A-Z0-9_]+$/.test(e.message)?e.message:'ALERT_FETCH_FAILED';
          if(!this.failure||now>=this.failure.until)this.failure={code:safe,until:safe===ALERT_POLICY.quotaCode?nextKstQuotaReset(now):now+ALERT_POLICY.failureHoldMs};
          if(this.cache)return {...this.cache,failCode:safe};
          throw Error(safe);}
        this.failure=undefined;
        try{this.options.store?.save(this.cache);}catch{/* 저장 실패는 수신 결과에 영향을 주지 않는다 */}
      }
      return this.cache;
  }
  async read(region:NationalQueryRegion):Promise<OfficialMessages>{
    const key=this.options.key()?.trim(),now=(this.options.clock??Date.now)();
    if(!key)return {state:'unlinked',source,items:[],code:'ALERT_AUTH_REQUIRED',message:'재난문자 전용 이용 권한·인증을 확인해야 합니다. 휴대폰 재난문자와 공식 안내를 확인하세요.'};
    try{const {page,at,failCode}=await this.load(key,now);const result=selectOfficialMessages(page,region,at,now);
      return failCode?{...result,state:'stale',code:failCode,message:fallbackMessage(at)}:result;}
    catch(e){const safe=e instanceof Error&&/^ALERT_[A-Z0-9_]+$/.test(e.message)?e.message:'ALERT_FETCH_FAILED';
      return {state:'error',source,items:[],code:safe,message:'재난문자 수신 실패 · 발령 여부 미확인. 휴대폰 재난문자와 공식 안내를 확인하세요.'};}
  }
}
