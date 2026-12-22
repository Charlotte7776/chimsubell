import {alertCandidates,rainCandidates,reportCandidates,riverCandidates,warningCandidates,type IncidentCandidate,type RiverIncidentObservation} from './incidentRules';
import type {ReplayBundle} from './replay';

export const REPLAY_BANNER='과거 재현 · 실제 당시 기록 아님 · 현재 규칙을 소급 적용';
export const LEAD_CAUTION='공식 경보가 이미 나온 시각과 같으며, 침수벨이 먼저 예측했다는 뜻이 아님';
export type ReplayKind='warning'|'river'|'alert'|'call'|'control'|'fact'|'rain';
export type Confidence='uncertain'|'secondary';
export type ReplaySource={title:string;url:string};
export interface TimelineItem{at:string;kind:ReplayKind;text:string;src:string;confidence?:Confidence;level?:string;warnKind?:string;alertText?:string|null;reportType?:string;mm?:number;station?:string;waterLevel?:number|null}
export interface HistoricalCase{id:string;title:string;type:string;region:{province:string;district:string;lat:number;lng:number};outcome?:string;onset?:{at:string;label:string;src:string;confidence?:Confidence};timeline:TimelineItem[];gaps:string[];archive?:boolean}
export interface HistoricalBundle{version:number;generatedAt:string;purpose:string;caution:string;sources:Record<string,ReplaySource>;events:HistoricalCase[]}
export type RuleVersion='before'|'after';
export interface ReplayReception{candidate:IncidentCandidate;event:TimelineItem;eventIndex:number;source:ReplaySource;needsReview:boolean}
const official=(url:string)=>{try{return /(^|\.)(go\.kr|korea\.kr)$/.test(new URL(url).hostname);}catch{return false;}};
export const needsReview=(item:{confidence?:Confidence},source?:ReplaySource)=>!!item.confidence||!!source&&!official(source.url);
export const replayTime=(at:string|number)=>new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
export function durationLabel(ms:number){const m=Math.floor(Math.abs(ms)/60000);return `${Math.floor(m/60)}시간 ${m%60}분${ms<0?' 뒤 접수':''}`;}
export function safeReplayUrl(value:string){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!Array.from(u.searchParams.keys()).some(k=>/key|token|auth/i.test(k));}catch{return false;}}

// Preserve the supplied document byte-for-byte in public/data. Only this derived
// in-memory view sorts events and joins the two previously preserved archives.
export function combineReplayCases(input:HistoricalBundle,geoje:ReplayBundle):HistoricalBundle{
 if(input.version!==1||!Array.isArray(input.events)||!input.events.length||!input.sources||geoje.version!==1||!Array.isArray(geoje.events))throw Error('재현 자료 형식이 올바르지 않습니다.');
 const sources={...input.sources};
 geoje.sources.forEach((s,i)=>{sources[`geoje-${i}`]={title:s.title,url:s.url};});
 const archives:HistoricalCase[]=geoje.events.filter(e=>['geoje-2026','geoje-2024'].includes(e.id)).map(e=>({id:e.id,title:e.title,type:'보존 관측 · 당시 수위 기준·유역 미확인',region:{province:'경상남도',district:'거제시',lat:34.8806,lng:128.6211},archive:true,gaps:[...e.notes,'침수 시작 시각 미확인 · 앞선 시간 산출 불가. 당시 수위 기준·관측소 유역이 없어 자동 접수하지 않습니다.'],timeline:e.frames.map(f=>({at:f.at,kind:'river',src:'geoje-0',waterLevel:f.waterLevel,text:`독봉교 수위 ${f.waterLevel===null?'결측':f.waterLevel+' m'} · 구천댐 RF ${f.gucheonMm??'결측'} / 연초댐 RF ${f.yeonchoMm??'결측'} mm (누적 방식 미확인)`}))}));
 const events=[...input.events,...archives].map(e=>({...e,timeline:[...e.timeline].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))}));
 const ids=new Set<string>();
 for(const e of events){
  if(ids.has(e.id)||!e.timeline.length)throw Error('사건 ID 중복 또는 비어 있는 시간축입니다.');ids.add(e.id);
  for(const item of [...e.timeline,...(e.onset?[e.onset]:[])]){
   if(!Number.isFinite(Date.parse(item.at))||!/[+-]\d\d:\d\d$|Z$/.test(item.at)||!sources[item.src]||!safeReplayUrl(sources[item.src].url))throw Error('시각·시간대 또는 출처를 확인할 수 없습니다.');
  }
 }
 return {...input,sources,events};
}

// Source A explicitly links Miho bridge, Miho river and Gungpyeong-2 underpass.
// 29.02 is elevation, NOT gauge depth. No polygon is invented and this proof
// cannot authorize a live candidate. Reviewed official release: 2023-07-28.
export function osongRiverInput(c:HistoricalCase,e:TimelineItem,sources:HistoricalBundle['sources']):RiverIncidentObservation|null{
 if(c.id!=='osong-2023'||e.kind!=='river'||e.src!=='A'||!sources.A||sources.A.url!=='https://m.korea.kr/briefing/pressReleaseView.do?newsId=156582892')return null;
 const stationId='replay:osong-2023:miho-bridge',sourceUrl=sources.A.url;
 const base:RiverIncidentObservation={stationId,stationName:'미호천교',riverName:'미호강',regionName:`${c.region.province} ${c.region.district}`,observedAt:e.at,datum:'elevation-m',sourceUrl,
  thresholds:{control:29.02},thresholdEvidence:{stationId,datum:'elevation-m',sourceUrl},
  scopeEvidence:{kind:'documented-site-link',stationId,riverName:'미호강',targetName:'궁평2지하차도',replayCaseId:c.id,sourceUrl},replayCaseId:c.id};
 if(e.at==='2023-07-14T17:20:00+09:00'&&e.text.includes('홍수주의보'))return {...base,notice:{level:'홍수주의보',command:'발령'}};
 if(e.at==='2023-07-15T04:10:00+09:00'&&e.text.includes('홍수경보'))return {...base,notice:{level:'홍수경보',command:'발령'}};
 if(e.at==='2023-07-15T06:40:00+09:00'&&e.text.includes('29.02m'))return {...base,waterLevel:29.02};
 return null;
}
export function candidatesForReplay(c:HistoricalCase,e:TimelineItem,index:number,sources:HistoricalBundle['sources'],version:RuleVersion):IncidentCandidate[]{
 const regionName=`${c.region.province} ${c.region.district}`,id=`${c.id}:${index}`;
 if(e.kind==='warning'){
  const kind=e.warnKind??(e.level?.includes('태풍')?'태풍':'호우');
  if(version==='before'&&!kind.includes('호우'))return [];
  return warningCandidates([{regionId:c.id,regionName,issuedAt:e.at,kind,level:e.level??'',command:e.text.includes('해제')?'해제':'발령'}],true);
 }
 if(e.kind==='river'&&version==='after'){const input=osongRiverInput(c,e,sources);return input?riverCandidates([input],true):[];}
 if(e.kind==='rain'&&typeof e.mm==='number'&&Number.isFinite(e.mm))return rainCandidates([{code:c.id,name:`${regionName} 비교사례 · 관측소 ${e.station??'미확인'}`,district:e.station??'문헌 관측 지점',rain60:e.mm,stations:1,observedAt:e.at}],true);
 // Unknown SMS text is NOT inferred from the event description.
 if(e.kind==='alert'&&e.alertText)return alertCandidates([{id,issuedAt:e.at,text:e.alertText,regions:[regionName]}],true);
 if(e.kind==='call')return reportCandidates([{id,type:e.reportType??'문헌 신고',observedAt:e.at,description:e.text,state:'pending',regionName}],true);
 return [];
}
export function buildReceptions(c:HistoricalCase,sources:HistoricalBundle['sources'],version:RuleVersion):ReplayReception[]{
 return c.timeline.flatMap((event,eventIndex)=>candidatesForReplay(c,event,eventIndex,sources,version).map(candidate=>({candidate:{...candidate,
  title:event.kind==='call'?`문헌 신고 · ${event.reportType??event.text}`:candidate.title,
  evidence:`문헌/보존 기록을 소급 입력 · ${event.text} · ${candidate.evidence}`},event,eventIndex,source:sources[event.src],needsReview:needsReview(event,sources[event.src])})));
}
export function replayBounds(c:HistoricalCase){const times=c.timeline.map(e=>Date.parse(e.at));if(c.onset)times.push(Date.parse(c.onset.at));return {start:Math.min(...times),end:Math.max(...times)};}
export function receptionsThrough(items:ReplayReception[],at:number){return items.filter(i=>Date.parse(i.event.at)<=at);}
export function firstReception(items:ReplayReception[],source?:IncidentCandidate['source'],highOnly=false){return items.find(i=>(!source||i.candidate.source===source)&&(!highOnly||i.candidate.severity==='high'))??null;}
export function advanceReplay(cursor:number,elapsedMs:number,speed:number,end:number){return Math.min(end,cursor+Math.max(0,elapsedMs)*speed);}
export function replaySkipReason(c:HistoricalCase,e:TimelineItem,version:RuleVersion){
 if(e.kind==='river')return c.archive?'당시 기준·관측소 유역 미확인 → 접수 보류':version==='before'?'보강 전 하천 규칙 없음':'수위·유역 근거 미확인 → 접수 보류';
 if(e.kind==='warning'&&e.warnKind==='태풍'&&version==='before')return '보강 전 태풍 규칙 없음';
 if(e.kind==='alert'&&!e.alertText)return '재난문자 원문 미확인 → 접수 제외';
 if(e.kind==='fact'||e.kind==='control')return '상황 비교용 기록 · 자동 접수 신호로 대체하지 않음';
 return '접수 기준 미충족';
}
