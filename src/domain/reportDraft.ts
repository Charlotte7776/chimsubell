// 11-11 관제 일일 상황보고 초안. 화면(시연)과 서버(AI 실패 시) 모두 쓰는 순수 함수.
// AI 에게 보내는 '사실 목록'도 여기서 만든다. 담당자 이름·처리자 이름은 넣지 않는다(역할만).
import {dailyReport,SEVERITY_LABEL,SOURCE_LABEL,stateLabel,type Incident,type IncidentSource,type JournalEntry} from './incidentRules';

type Report=ReturnType<typeof dailyReport>;
const CONTACT=/https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+|(?:\+?82[- .]?)?0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}/gi;
const short=(s:string,n:number)=>{const t=s.replace(CONTACT,'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t;};
const kst=(iso:string)=>{const d=new Date(Date.parse(iso)+9*3600_000);return `${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
const sev=(i:Incident)=>SEVERITY_LABEL[i.severity??'medium'];
const sources=(r:Report)=>(Object.keys(r.bySource) as IncidentSource[]).filter(k=>r.bySource[k]).map(k=>`${SOURCE_LABEL[k]} ${r.bySource[k]}`).join(', ')||'없음';

// AI 입력용 사실 목록. 이 목록에 없는 내용은 보고서에 쓰지 않도록 지시한다.
export function reportFacts(r:Report,isToday:boolean){
  const lines=[`날짜: ${r.day}${isToday?' (오늘, 작성 시점 기준)':''}`,`신규 접수 ${r.createdCount}건 (${sources(r)}), 완료 ${r.closedCount}건${isToday?`, 현재 열린 사건 ${r.openCount}건`:''}`];
  const list=(isToday?[...r.open,...r.created.filter(i=>!r.open.includes(i))]:r.created).slice(0,40);
  if(list.length){lines.push('사건 목록:');for(const i of list){const last=i.history[i.history.length-1];
    lines.push(`- [${sev(i)}][${stateLabel(i.state)}] ${short(i.title,80)} / 지역 ${short(i.regionName,40)} / 출처 ${SOURCE_LABEL[i.source]} / 접수 ${kst(i.createdAt)}${i.dueAt?` / 기한 ${kst(i.dueAt)}`:''}${last&&last.note?` / 마지막 처리 ${kst(last.at)}: ${short(last.note,100)}`:''}`);}}
  const notes=r.entries.filter(e=>e.kind!=='auto').slice(-40);
  if(notes.length){lines.push('운영자·시스템 일지:');for(const e of notes)lines.push(`- ${kst(e.at)} ${e.kind==='system'?'(시스템)':''} ${short(e.text,120)}`);}
  return lines.join('\n');
}

// 키가 없거나 AI 가 실패할 때, 시연 화면에서 쓰는 규칙 초안.
export function ruleReportDraft(r:Report,isToday:boolean){
  const open=isToday?r.open:[];const high=open.filter(i=>(i.severity??'medium')==='high');
  const parts=[`[${r.day} 관제 상황보고]`,
    `1. 개요: 신규 접수 ${r.createdCount}건(${sources(r)}), 완료 ${r.closedCount}건${isToday?`, 현재 열린 사건 ${r.openCount}건`:''}.`,
    `2. 주요 사건: ${(high.length?high:r.created).slice(0,5).map(i=>`${short(i.title,40)}(${short(i.regionName,20)}, ${stateLabel(i.state)})`).join('; ')||'해당 없음'}.`,
    `3. 인수인계: ${open.length?open.slice(0,5).map(i=>`${short(i.title,40)} — ${stateLabel(i.state)}${i.dueAt?`, 기한 ${kst(i.dueAt)}`:''}`).join('; '):'열린 사건 없음'}.`,
    '4. 유의: 자동 접수는 확인 대상이며 침수 확정·공식 경보가 아닙니다. 자료 미수신·미접수는 안전을 뜻하지 않습니다.'];
  return parts.join('\n');
}
export type {Incident,JournalEntry};
