// 11-01 관제 P2 사건 대응 보드. 자동 접수 후보(강수 30mm·호우특보·지역 재난문자·시민 제보)와 상태 흐름.
// 여기서 위험을 새로 판정하지 않는다. "확인 필요"는 사람이 볼 대상이라는 뜻이지 위험 판정이 아니다.
import {isReleaseText} from './alertRelevance';
export type IncidentSource='rain'|'warning'|'river'|'alert'|'report'|'manual';
export type IncidentState='new'|'checking'|'assigned'|'requested'|'replied'|'closed'|'held';
export const INCIDENT_STATES:ReadonlyArray<{id:IncidentState;label:string;short:string}>=[
 {id:'new',label:'확인 필요',short:'확인 필요'},{id:'checking',label:'확인 중',short:'확인 중'},{id:'assigned',label:'담당 지정',short:'담당'},
 {id:'requested',label:'조치 요청',short:'조치 요청'},{id:'replied',label:'회신 받음',short:'회신'},{id:'held',label:'보류',short:'보류'},{id:'closed',label:'완료',short:'완료'},
];
export const INCIDENT_TRANSITIONS:Record<IncidentState,IncidentState[]>={
 new:['checking','held','closed'],checking:['assigned','requested','held','closed'],assigned:['requested','replied','held','closed'],
 requested:['replied','held','closed'],replied:['requested','closed','held'],held:['checking','closed'],closed:['checking'],
};
export const SOURCE_LABEL:Record<IncidentSource,string>={rain:'전국 강수 자동 수집',warning:'기상청 특보',river:'홍수통제소 수위·특보',alert:'행안부 재난문자',report:'시민 제보',manual:'운영자 직접 접수'};
export const DEFAULT_ASSIGNEE='이승민';
export const INCIDENT_RAIN_MM=30;
// 11-11 자동 접수 사건의 근거 유효시간. 이 시간이 지나도록 아무도 손대지 않은('확인 필요' 그대로) 자동 사건만
// 시스템이 종료한다. 처리 완료가 아니라 '확인 기록 없이 근거 기간 경과'임을 이력에 남긴다. 시민 제보·직접 접수는 자동 종료하지 않는다.
export const AUTO_EXPIRE_HOURS:Partial<Record<IncidentSource,number>>={rain:3,warning:12,alert:12,river:12};
export const AUTO_EXPIRE_NOTE='자동 종료 · 근거 자료 유효시간이 지나도록 확인 기록 없음 (처리 완료 아님)';
export function expiredAutoIncident(i:{source:IncidentSource;state:IncidentState;observedAt:string;synthetic:boolean;history?:ReadonlyArray<unknown>},now:number){
 // 메모(시설 확인 기록 포함)가 한 줄이라도 있으면 사람이 손댄 사건이다.
 const hours=AUTO_EXPIRE_HOURS[i.source];if(!hours||i.state!=='new'||i.synthetic||(i.history?.length??0)>1)return false;
 const t=Date.parse(i.observedAt);return Number.isFinite(t)&&now-t>hours*3600_000;
}
// 침수·호우 맥락의 문자만 접수한다. '통제'·'지하차도' 단독은 행사 통제·우회 안내까지 걸려 제외했다(11-01 v2 실측).
export const ALERT_RELEASE_PATTERN={test:isReleaseText};
export const ALERT_INCIDENT_PATTERN=/침수|호우|범람|폭우|월류|홍수|산사태|수위\s?상승|저지대|지하차도\s?(침수|진입\s?금지)|하천\s?(범람|통제|출입)|대피\s?(명령|권고|하세요|바랍니다)/;
export type IncidentSeverity='high'|'medium'|'low';
export const SEVERITY_LABEL:Record<IncidentSeverity,string>={high:'심각',medium:'주의',low:'참고'};
// 심각도는 '먼저 볼 순서'일 뿐 위험 판정이 아니다. 강수 50mm↑·호우경보·대피/범람/홍수 문자=심각, 30mm↑·호우주의보·침수 문자·지하차도/침수 제보=주의, 나머지=참고.
export const severityOrder=(s:IncidentSeverity)=>s==='high'?0:s==='medium'?1:2;
export interface IncidentHistory{at:string;actor:string;note:string;state:IncidentState;assignee?:string;dueAt?:string}
export interface Incident{id:string;key:string;source:IncidentSource;severity:IncidentSeverity;title:string;regionCode?:string;regionName:string;evidence:string;observedAt:string;createdAt:string;updatedAt:string;state:IncidentState;assignee:string;dueAt?:string;synthetic:boolean;caseTag?:string;history:IncidentHistory[]}
export interface IncidentCandidate{key:string;source:IncidentSource;severity:IncidentSeverity;title:string;regionCode?:string;regionName:string;evidence:string;observedAt:string;synthetic:boolean;caseTag?:string}
export interface JournalEntry{id:string;at:string;actor:string;kind:'auto'|'manual'|'system';text:string;incidentId?:string}
export const stateLabel=(s:IncidentState)=>INCIDENT_STATES.find(x=>x.id===s)?.label??s;
export const canTransition=(from:IncidentState,to:IncidentState)=>INCIDENT_TRANSITIONS[from]?.includes(to)??false;
export const isOpen=(i:Pick<Incident,'state'>)=>i.state!=='closed';
const kst=(iso:string)=>{const t=Date.parse(iso);if(!Number.isFinite(t))return '시각 미확인';const d=new Date(t+9*3600_000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
export const kstDay=(iso:string)=>new Date(Date.parse(iso)+9*3600_000).toISOString().slice(0,10);

export function rainCandidates(districts:ReadonlyArray<{code:string;name:string;district?:string;rain60:number|null;rainHr1?:number|null;stations:number;observedAt:string}>,synthetic=false):IncidentCandidate[]{
 const out:IncidentCandidate[]=[];
 for(const d of districts){const rain=d.rain60??d.rainHr1??null;if(rain===null||rain<INCIDENT_RAIN_MM)continue;
  out.push({key:`rain:${d.code}:${d.observedAt}`,source:'rain',severity:rain>=50?'high':'medium',title:`${d.district??d.name} 60분 강수 ${rain} mm`,regionCode:d.code,regionName:d.name,evidence:`${synthetic?'가상 입력':'기상청 AWS'} ${d.stations}지점 중 최대 60분 강수 ${rain} mm · 관측 ${kst(d.observedAt)} KST · 지역 전체 침수 판정 아님`,observedAt:d.observedAt,synthetic});}
 return out;
}
export function warningCandidates(items:ReadonlyArray<{regionId?:string;regionName:string;regionUpName?:string;issuedAt:string;effectiveAt?:string;kind:string;level:string;command:string;sea?:boolean}>,synthetic=false):IncidentCandidate[]{
 // 11-24 Codex 상의: 화면(실시간 지역)처럼 사건 접수에서도 예비특보·아직 발효 전인 특보는 뺀다.
 const now=Date.now();
 return items.filter(w=>/호우|태풍/.test(w.kind)&&!w.sea&&!/해제/.test(w.command+' '+w.kind+' '+w.level)&&!/예비/.test(w.command+' '+w.kind+' '+w.level)&&!(Number.isFinite(Date.parse(w.effectiveAt??''))&&Date.parse(w.effectiveAt!)>now+5*60_000)).map(w=>({key:`warning:${w.regionId??w.regionName}:${w.issuedAt}`,source:'warning' as const,severity:(w.level.includes('경보')?'high':'medium') as IncidentSeverity,title:`${w.regionName} ${w.kind.includes('태풍')?'태풍':'호우'}${w.level.includes('경보')?'경보':w.level.includes('주의')?'주의보':w.level} ${w.command}`,regionName:[w.regionUpName,w.regionName].filter(Boolean).join(' '),evidence:`기상청 특보 ${w.kind} ${w.level} · 발표 ${kst(w.issuedAt)} KST${w.effectiveAt?` · 발효 ${kst(w.effectiveAt)} KST`:''}`,observedAt:w.issuedAt,synthetic}));
}

// Live inputs must carry the existing verifiedRiverBasins/verifyBasin result.
// A documented hydrologic site link is accepted ONLY for retrospective, synthetic
// replay; it neither adds a catchment polygon nor authorizes live risk scoring.
export interface RiverIncidentObservation {
 stationId:string; stationName:string; riverName:string; regionName:string; observedAt:string;
 waterLevel?:number; datum:'elevation-m'|'gauge-m'; sourceUrl:string;
 thresholds:{attention?:number;warning?:number;control?:number};
 thresholdEvidence:{stationId:string;datum:'elevation-m'|'gauge-m';sourceUrl:string};
 scopeEvidence:
  | {kind:'verified-station-catchment';stationId:string;status:'matched';basinId:string;sourceUrl:string}
  | {kind:'documented-site-link';stationId:string;riverName:string;targetName:string;replayCaseId:string;sourceUrl:string};
 replayCaseId?:string;
 notice?:{level:'홍수주의보'|'홍수경보';command:string;sea?:boolean};
}
const officialEvidenceUrl=(value:string)=>{try{const u=new URL(value);return u.protocol==='https:'&&(/(^|\.)go\.kr$/.test(u.hostname)||/(^|\.)korea\.kr$/.test(u.hostname))&&!u.username&&!u.password&&!u.hash&&![...u.searchParams.keys()].some(k=>/key|token|auth/i.test(k));}catch{return false;}};
export function riverCandidates(items:ReadonlyArray<RiverIncidentObservation>,synthetic=false):IncidentCandidate[]{
 const out:IncidentCandidate[]=[];
 for(const r of items){
  const scope=r.scopeEvidence,proof=r.thresholdEvidence,t=r.thresholds;
  if(!r.stationId||!r.riverName||!Number.isFinite(Date.parse(r.observedAt))||!scope||!proof||!t||
   scope.stationId!==r.stationId||proof.stationId!==r.stationId||proof.datum!==r.datum||
   ![r.sourceUrl,scope.sourceUrl,proof.sourceUrl].every(officialEvidenceUrl))continue;
  const scoped=scope.kind==='verified-station-catchment'?scope.status==='matched'&&!!scope.basinId:
   scope.kind==='documented-site-link'&&synthetic&&!!r.replayCaseId&&scope.replayCaseId===r.replayCaseId&&scope.riverName===r.riverName&&!!scope.targetName;
  const entries=Object.values(t);
  if(!scoped||!['elevation-m','gauge-m'].includes(r.datum)||!entries.length||entries.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<=0)||
   (t.attention!==undefined&&t.warning!==undefined&&t.attention>=t.warning))continue;
  if(r.notice&&(r.notice.sea||/해제/.test(r.notice.command)||!['홍수주의보','홍수경보'].includes(r.notice.level)))continue;
  let severity:IncidentSeverity|null=null,reason='';
  if(r.notice){severity=r.notice.level==='홍수경보'?'high':'medium';reason=r.notice.level;}
  if(typeof r.waterLevel==='number'&&Number.isFinite(r.waterLevel)){
   if(t.control!==undefined&&r.waterLevel>=t.control){severity='high';reason=`통제 기준 ${t.control} m 도달`;}
   else if(t.warning!==undefined&&r.waterLevel>=t.warning){severity='high';reason=`경보 기준 ${t.warning} m 도달`;}
   else if(!severity&&t.attention!==undefined&&r.waterLevel>=t.attention){severity='medium';reason=`주의 기준 ${t.attention} m 도달`;}
  }
  if(!severity)continue;
  out.push({key:`river:${r.stationId}:${r.observedAt}`,source:'river',severity,title:`${r.stationName} · ${reason}`,regionName:r.regionName,
   evidence:`${r.riverName} · ${kst(r.observedAt)} KST · ${r.datum==='elevation-m'?'해발수위':'관측소 기준 수위'}${r.waterLevel!==undefined?` ${r.waterLevel} m`:''} · ${scope.kind==='documented-site-link'?scope.targetName+'의 문헌상 수문 연결 · 소급 적용':'검증된 관측소 유역'} · 사람이 확인할 대상이며 침수 판정 아님`,observedAt:r.observedAt,synthetic});
 }
 return out;
}
export function alertCandidates(items:ReadonlyArray<{id:string;issuedAt:string;text:string;regions:string[];step?:string;kind?:string}>,synthetic=false):IncidentCandidate[]{
 // 11-24 점검: '호우주의보 해제' 문자가 '호우'로 사건이 되던 것 제외.
 return items.filter(a=>ALERT_INCIDENT_PATTERN.test(a.text)&&!ALERT_RELEASE_PATTERN.test(a.text)).map(a=>({key:`alert:${a.id}`,source:'alert' as const,severity:(/대피|범람|홍수|월류|산사태/.test(a.text)?'high':'medium') as IncidentSeverity,title:`재난문자 · ${a.regions[0]??'지역 미확인'} · ${a.text.replace(/\s+/g,' ').slice(0,36)}${a.text.length>36?'…':''}`,regionName:a.regions.slice(0,3).join(', ')||'지역 미확인',evidence:`${a.step||''} ${a.kind||''} · ${kst(a.issuedAt)} KST · ${a.text.replace(/\s+/g,' ').slice(0,300)}`.trim(),observedAt:a.issuedAt,synthetic}));
}
export function reportCandidates(reports:ReadonlyArray<{id:string;type:string;observedAt:string;description:string;state:string;regionName?:string}>,synthetic=false):IncidentCandidate[]{
 return reports.filter(r=>r.state==='pending').map(r=>({key:`report:${r.id}`,source:'report' as const,severity:(/지하차도|침수/.test(r.type)?'medium':'low') as IncidentSeverity,title:`시민 제보 · ${r.type}`,regionName:r.regionName??'제보 위치(지도 확인)',evidence:`제보 시각 ${kst(r.observedAt)} KST · ${r.description.slice(0,300)} · 제보만으로 통행 안전을 판단하지 않음`,observedAt:r.observedAt,synthetic}));
}
export function incidentFromCandidate(c:IncidentCandidate,id:string,now:number,assignee=DEFAULT_ASSIGNEE):Incident{
 const at=new Date(now).toISOString();
 return {id,key:c.key,source:c.source,severity:c.severity??'medium',title:c.title,regionCode:c.regionCode,regionName:c.regionName,evidence:c.evidence,observedAt:c.observedAt,createdAt:at,updatedAt:at,state:'new',assignee,synthetic:c.synthetic,...(c.caseTag?{caseTag:c.caseTag}:{}),history:[{at,actor:'시스템',note:`자동 접수 · ${SOURCE_LABEL[c.source]}`,state:'new',assignee}]};
}
export function applyIncidentChange(incident:Incident,change:{state?:IncidentState;assignee?:string;dueAt?:string;note:string;actor:string},now:number):Incident{
 if(change.state&&change.state!==incident.state&&!canTransition(incident.state,change.state))throw Error('INCIDENT_TRANSITION');
 const at=new Date(now).toISOString(),state=change.state??incident.state,assignee=change.assignee??incident.assignee,dueAt=change.dueAt===undefined?incident.dueAt:change.dueAt||undefined;
 return {...incident,state,assignee,dueAt,updatedAt:at,history:[...incident.history,{at,actor:change.actor,note:change.note,state,assignee,...(dueAt?{dueAt}:{})}]};
}
export function incidentSummary(list:ReadonlyArray<Incident>){
 const counts=Object.fromEntries(INCIDENT_STATES.map(s=>[s.id,0])) as Record<IncidentState,number>;
 for(const i of list)counts[i.state]=(counts[i.state]??0)+1;
 const overdue=list.filter(i=>isOpen(i)&&i.dueAt&&Date.parse(i.dueAt)<Date.now()).length;
 return {counts,open:list.filter(isOpen).length,needsCheck:counts.new,overdue};
}
export function dailyReport(incidents:ReadonlyArray<Incident>,journal:ReadonlyArray<JournalEntry>,day:string){
 const created=incidents.filter(i=>kstDay(i.createdAt)===day),closed=incidents.filter(i=>i.state==='closed'&&kstDay(i.updatedAt)===day),open=incidents.filter(isOpen);
 const bySource=Object.fromEntries((Object.keys(SOURCE_LABEL) as IncidentSource[]).map(s=>[s,created.filter(i=>i.source===s).length])) as Record<IncidentSource,number>;
 return {day,createdCount:created.length,closedCount:closed.length,openCount:open.length,bySource,created,open,entries:journal.filter(e=>kstDay(e.at)===day)};
}
