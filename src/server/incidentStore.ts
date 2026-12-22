// 11-01 관제 P2: 사건·일지 영구 저장(운영 서버 /data/cache 볼륨). 이력은 추가만 하고 지우지 않는다.
import {mkdir,open,readFile,rename,rm} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {OperationInputError,OperationUnavailableError} from './operationErrors';
import {applyIncidentChange,incidentFromCandidate,dailyReport,INCIDENT_STATES,DEFAULT_ASSIGNEE,expiredAutoIncident,AUTO_EXPIRE_NOTE,type Incident,type IncidentCandidate,type IncidentState,type JournalEntry} from '../domain/incidentRules';

type State={version:1;revision:number;incidents:Incident[];journal:JournalEntry[];feeds:Record<string,{state:string;at:string}>};
export const INCIDENT_LIMITS={maxIncidents:2000,maxJournal:5000,closedRetentionDays:30,maxHistory:60} as const;
const text=(v:unknown,min:number,max:number,label:string)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||/[<>\u0000-\u001f]/.test(v))throw new OperationInputError(`${label}: ${min}~${max}자, 꺾쇠·제어문자 없이 적어 주세요.`);return v.trim();};
const noContact=(v:string)=>{if(/https?:\/\/|www\.|[\w.+-]+@[\w.-]+|(?:\+?82[- .]?)?0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}/i.test(v))throw new OperationInputError('메모에 전화번호·이메일·URL을 넣지 마세요.');return v;};
const isoOrUndefined=(v:unknown)=>{if(v===undefined||v===null||v==='')return undefined;if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw new OperationInputError('기한 시각 형식을 확인하세요.');return new Date(v).toISOString();};
const validState=(v:unknown):IncidentState|undefined=>{if(v===undefined)return undefined;if(!INCIDENT_STATES.some(s=>s.id===v))throw new OperationInputError('상태값을 확인하세요.');return v as IncidentState;};

export class IncidentStore{
 private serial:Promise<unknown>=Promise.resolve();
 constructor(private path:string,private clock=Date.now){}
 private async load():Promise<State>{
  try{const s=JSON.parse(await readFile(this.path,'utf8'));
   if(s.version!==1||!Number.isSafeInteger(s.revision)||!Array.isArray(s.incidents)||!Array.isArray(s.journal)||typeof s.feeds!=='object')throw Error('invalid');
   return s;}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return {version:1,revision:0,incidents:[],journal:[],feeds:{}};throw new OperationUnavailableError('사건 저장소를 읽을 수 없어 처리를 보류합니다.');}
 }
 private change<T>(op:(state:State,now:number)=>T,skipUnchanged=false):Promise<T>{
  const run=this.serial.then(async()=>{
   const state=await this.load(),now=this.clock();const before=skipUnchanged?JSON.stringify(state):'';
   const cutoff=now-INCIDENT_LIMITS.closedRetentionDays*86400000;
   state.incidents=state.incidents.filter(i=>i.state!=='closed'||Date.parse(i.updatedAt)>cutoff);
   if(state.journal.length>INCIDENT_LIMITS.maxJournal)state.journal=state.journal.slice(-INCIDENT_LIMITS.maxJournal);
   const result=op(state,now);
   if(skipUnchanged&&JSON.stringify(state)===before)return result;
   state.revision++;const serialized=JSON.stringify(state);
   if(Buffer.byteLength(serialized)>8*1024*1024)throw new OperationUnavailableError('사건 저장 용량을 초과했습니다.');
   const tmp=this.path+'.'+randomUUID()+'.tmp';
   try{await mkdir(dirname(this.path),{recursive:true});const f=await open(tmp,'wx',0o600);try{await f.writeFile(serialized);await f.sync();}finally{await f.close();}await rename(tmp,this.path);}
   catch{await rm(tmp,{force:true}).catch(()=>{});throw new OperationUnavailableError('사건 저장소에 저장하지 못했습니다. 저장 완료가 아닙니다.');}
   return result;
  });
  this.serial=run.catch(()=>{});return run;
 }
 private journalEntry(state:State,now:number,entry:Omit<JournalEntry,'id'|'at'>){const item:JournalEntry={id:randomUUID(),at:new Date(now).toISOString(),...entry};state.journal.push(item);return item;}
 // 같은 key(출처+대상+시각)는 한 번만 접수한다. 반복 수집으로 중복 사건이 생기지 않는다.
 async upsertAuto(candidates:IncidentCandidate[]){
  return this.change((state,now)=>{
   const keys=new Set(state.incidents.map(i=>i.key));const created:Incident[]=[];
   for(const c of candidates){if(keys.has(c.key)||state.incidents.length+created.length>=INCIDENT_LIMITS.maxIncidents)continue;
    const incident=incidentFromCandidate(c,randomUUID(),now);created.push(incident);keys.add(c.key);
    this.journalEntry(state,now,{actor:'시스템',kind:'auto',text:`자동 접수 · ${incident.title}`,incidentId:incident.id});}
   state.incidents.push(...created);return {created:created.length};
  },true);
 }
 // 수집 상태가 바뀔 때만 일지에 남긴다(정상→실패, 실패→정상).
 async recordFeed(name:string,feedState:string,message:string){
  return this.change((state,now)=>{
   const previous=state.feeds[name]?.state;if(previous===feedState)return false;
   state.feeds[name]={state:feedState,at:new Date(now).toISOString()};
   if(previous!==undefined||feedState!=='received')this.journalEntry(state,now,{actor:'시스템',kind:'system',text:`${name} 수신 상태 ${previous??'(처음)'} → ${feedState}${message?' · '+message:''}`});
   return true;
  },true);
 }
 async create(body:any){
  return this.change((state,now)=>{
   const actor=noContact(text(body?.actor,1,40,'담당자')),title=noContact(text(body?.title,2,120,'제목')),regionName=noContact(text(body?.regionName,1,80,'지역')),evidence=noContact(text(body?.evidence,2,1000,'근거'));
   if(state.incidents.length>=INCIDENT_LIMITS.maxIncidents)throw new OperationInputError('사건 수용량에 도달했습니다.');
   const severity=body?.severity===undefined?'medium':body.severity;if(!['high','medium','low'].includes(severity))throw new OperationInputError('심각도는 high/medium/low 입니다.');
   const incident=incidentFromCandidate({key:`manual:${randomUUID()}`,source:'manual',severity,title,regionName,evidence,observedAt:new Date(now).toISOString(),synthetic:false},randomUUID(),now,body?.assignee?noContact(text(body.assignee,1,40,'담당자')):DEFAULT_ASSIGNEE);
   incident.history[0]={...incident.history[0],actor,note:'운영자 직접 접수'};
   state.incidents.push(incident);this.journalEntry(state,now,{actor,kind:'manual',text:`직접 접수 · ${title}`,incidentId:incident.id});return incident;
  });
 }
 async update(id:string,body:any){
  return this.change((state,now)=>{
   const index=state.incidents.findIndex(i=>i.id===id);if(index<0)throw new OperationInputError('사건을 찾을 수 없습니다.');
   const incident=state.incidents[index];if(incident.history.length>=INCIDENT_LIMITS.maxHistory)throw new OperationInputError('이력 한도에 도달했습니다.');
   const change={state:validState(body?.state),assignee:body?.assignee===undefined?undefined:noContact(text(body.assignee,1,40,'담당자')),dueAt:body?.dueAt===undefined?undefined:(isoOrUndefined(body.dueAt)??''),note:noContact(text(body?.note,2,500,'메모')),actor:noContact(text(body?.actor,1,40,'처리자'))};
   let next:Incident;try{next=applyIncidentChange(incident,change,now);}catch{throw new OperationInputError(`'${incident.state}'에서 '${change.state}'(으)로 바꿀 수 없습니다.`);}
   state.incidents[index]=next;
   this.journalEntry(state,now,{actor:change.actor,kind:'manual',text:`${next.title} · ${change.state&&change.state!==incident.state?`${incident.state}→${next.state} · `:''}${change.note}`,incidentId:id});
   return next;
  });
 }
 // 11-11 근거 유효시간이 지난 미확인 자동 사건을 종료한다(처리 완료 아님을 이력·일지에 남김).
 async expireAuto(){
  return this.change((state,now)=>{let count=0;
   state.incidents=state.incidents.map(i=>{if(!expiredAutoIncident(i,now))return i;count++;
    const next=applyIncidentChange(i,{state:'closed',note:AUTO_EXPIRE_NOTE,actor:'시스템'},now);
    this.journalEntry(state,now,{actor:'시스템',kind:'system',text:`${i.title} · ${AUTO_EXPIRE_NOTE}`,incidentId:i.id});return next;});
   return count;
  },true);
 }
 // 11-11 제보 검토 결과처럼 시스템이 남기는 기록. 상태·담당은 바꾸지 않는다. 대상이 없으면 아무것도 하지 않는다.
 async annotateByKey(key:string,note:string){
  return this.change((state,now)=>{
   const index=state.incidents.findIndex(i=>i.key===key);if(index<0)return false;
   const incident=state.incidents[index];if(incident.history.length>=INCIDENT_LIMITS.maxHistory)return false;
   const clean=note.replace(/[<>\u0000-\u001f]/g,' ').trim().slice(0,500);if(clean.length<2)return false;
   state.incidents[index]=applyIncidentChange(incident,{note:clean,actor:'시스템'},now);
   this.journalEntry(state,now,{actor:'시스템',kind:'auto',text:`${incident.title} · ${clean}`,incidentId:incident.id});return true;
  },true);
 }
 async addJournal(body:any){
  return this.change((state,now)=>this.journalEntry(state,now,{actor:noContact(text(body?.actor,1,40,'작성자')),kind:'manual',text:noContact(text(body?.text,2,500,'일지'))}));
 }
 // 공개 요약(건수만): 관제 '지금 할 일'·알림용. 제목·지역·메모 등 내용은 내보내지 않는다.
 async summary(){await this.serial;const s=await this.load();const open=s.incidents.filter(i=>i.state!=='closed');
  return {open:open.length,needsCheck:open.filter(i=>i.state==='new').length,high:open.filter(i=>(i.severity??'medium')==='high').length,overdue:open.filter(i=>i.dueAt&&Date.parse(i.dueAt)<Date.now()).length,updatedAt:new Date().toISOString()};}
 async snapshot(){await this.serial;const s=await this.load();return {revision:s.revision,incidents:s.incidents,journal:s.journal.slice(-300),feeds:s.feeds};}
 async report(day:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new OperationInputError('날짜는 YYYY-MM-DD 형식입니다.');
  await this.serial;const s=await this.load();return dailyReport(s.incidents,s.journal,day);
 }
}
