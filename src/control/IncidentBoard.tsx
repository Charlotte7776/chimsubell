import React,{useEffect,useMemo,useRef,useState} from 'react';
import {BookOpen,ClipboardCheck,Clock3,FileText,Info,KeyRound,Plus,RefreshCw,Siren,UserRound} from 'lucide-react';
import {ruleReportDraft} from '../domain/reportDraft';
import {FACILITY_STEPS,facilityNote,type FacilityKind} from '../domain/facilityChecks';
import {FacilityCheckPanel} from './FacilityCheckPanel';
import {OpsFlowIntro} from './OpsFlowIntro';
import {applyIncidentChange,canTransition,dailyReport,DEFAULT_ASSIGNEE,INCIDENT_STATES,incidentFromCandidate,incidentSummary,isOpen,kstDay,rainCandidates,reportCandidates,SEVERITY_LABEL,severityOrder,SOURCE_LABEL,stateLabel,warningCandidates,type Incident,type IncidentCandidate,type IncidentSeverity,type IncidentState,type JournalEntry} from '../domain/incidentRules';
// CSS는 main.tsx 에서 읽는다(서버 렌더링 테스트가 .css import 를 못 읽음).

type Snapshot={revision:number;incidents:Incident[];journal:JournalEntry[];feeds:Record<string,{state:string;at:string}>};
const TOKEN_KEY='rainpath.operatorToken.session';
const kst=(iso?:string)=>{const t=Date.parse(iso??'');if(!Number.isFinite(t))return '—';const d=new Date(t+9*3600_000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
const uid=()=>(typeof crypto!=='undefined'&&'randomUUID' in crypto?crypto.randomUUID():Math.random().toString(16).slice(2));
// 합성 시연: 같은 접수 규칙을 가상 입력에 적용해 "사건이 자동으로 올라오는" 흐름을 보여준다.
export function demoIncidentSeeds(spec:{label:string;province:string;district:string;rain:number},advisory:boolean,reports:ReadonlyArray<{id:string;kind:string;description:string;state:string}>,now=Date.now()):IncidentCandidate[]{
 const at=new Date(now-10*60_000).toISOString();
 return [
  ...rainCandidates([{code:`demo:${spec.district}`,name:`${spec.province} ${spec.district}`,district:spec.district,rain60:spec.rain,stations:3,observedAt:at}],true),
  ...(advisory?warningCandidates([{regionName:spec.district,regionUpName:spec.province,issuedAt:new Date(now-25*60_000).toISOString(),effectiveAt:new Date(now-20*60_000).toISOString(),kind:'호우',level:'주의',command:'발표',sea:false}],true):[]),
  ...reportCandidates(reports.filter(r=>r.state==='대기').map(r=>({id:r.id,type:r.kind,observedAt:new Date(now-12*60_000).toISOString(),description:r.description,state:'pending',regionName:spec.label+' · 가상 제보 위치'})),true),
 ];
}
export function IncidentBoard({mode,demoSeeds,demoLabel}:{mode:'live'|'demo';demoSeeds?:IncidentCandidate[];demoLabel?:string}){
 const [token,setToken]=useState(()=>{try{return sessionStorage.getItem(TOKEN_KEY)??'';}catch{return '';}});
 const [data,setData]=useState<Snapshot|null>(()=>mode==='demo'?{revision:0,incidents:(demoSeeds??[]).map(c=>incidentFromCandidate(c,uid(),Date.now())),journal:(demoSeeds??[]).map(c=>({id:uid(),at:new Date().toISOString(),actor:'시스템',kind:'auto' as const,text:`자동 접수 · ${c.title}`})),feeds:{}}:null);
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState<'open'|IncidentState|'all'>('open'),[selectedId,setSelectedId]=useState<string|null>(null),[tab,setTab]=useState<'board'|'journal'|'report'>('board');
 const [note,setNote]=useState(''),[assignee,setAssignee]=useState(DEFAULT_ASSIGNEE),[dueAt,setDueAt]=useState(''),[actor,setActor]=useState(DEFAULT_ASSIGNEE),[journalText,setJournalText]=useState('');
 const [manual,setManual]=useState({title:'',regionName:'',evidence:'',severity:'medium' as IncidentSeverity}),[extraDay,setExtraDay]=useState('');
 const today=kstDay(new Date().toISOString());
 // 11-11 UI 압축용 상태: 직접 접수 모달, 상세 드로어(좁은 화면), 일지 종류·개수, 토스트 자동 닫힘.
 const [manualOpen,setManualOpen]=useState(false),[drawerOpen,setDrawerOpen]=useState(false),[journalFilter,setJournalFilter]=useState<'all'|'manual'|'auto'|'system'>('all'),[journalLimit,setJournalLimit]=useState(30);
 useEffect(()=>{if(!message)return;const t=window.setTimeout(()=>setMessage(''),4000);return()=>clearTimeout(t);},[message]);
 useEffect(()=>{if(!drawerOpen&&!manualOpen)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){setDrawerOpen(false);setManualOpen(false);}};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[drawerOpen,manualOpen]);
 // 11-11 일일 상황보고 초안: 운영은 서버 AI(실패 시 규칙), 시연은 화면에서 규칙 초안. 저장하지 않는다.
 const [drafts,setDrafts]=useState<Record<string,{text?:string;note:string;busy?:boolean}>>({});
 const makeDraft=async(day:string,r:ReturnType<typeof dailyReport>)=>{
  setDrafts(d=>({...d,[day]:{...d[day],note:'작성 중…',busy:true}}));
  try{
   if(local){setDrafts(d=>({...d,[day]:{text:ruleReportDraft(r,day===today),note:mode==='demo'?'규칙 초안(합성 시연) · 운영에서는 AI가 작성합니다':'규칙 초안(체험) · 관리자 키를 넣으면 AI가 작성합니다'}}));return;}
   const v=await request('/report/draft',{date:day});setDrafts(d=>({...d,[day]:{text:String(v.draft??''),note:String(v.note??'초안')}}));
  }catch(e){setDrafts(d=>({...d,[day]:{...d[day],busy:false,note:e instanceof Error?e.message:'초안을 만들지 못했습니다.'}}));}
 };
 // 11-23 사건 보고서 초안(종료·중간): 운영은 운영자 경로, 시연은 합성 사건만 받는 시연 경로. 둘 다 AI(실패·한도면 규칙). 저장하지 않는다.
 const [incDrafts,setIncDrafts]=useState<Record<string,{text?:string;note:string;busy?:boolean}>>({});
 const makeIncidentDraft=async(incident:Incident)=>{
  setIncDrafts(d=>({...d,[incident.id]:{...d[incident.id],note:'작성 중…',busy:true}}));
  try{
   let v:any;
   if(local){const journal=(data?.journal??[]).filter(e=>e.incidentId===incident.id);
    const r=await fetch('/api/demo/incident-report-draft',{method:'POST',headers:{'Content-Type':'application/json','X-RainPath-Action':'1'},credentials:'same-origin',signal:AbortSignal.timeout(40000),body:JSON.stringify({incident:{...incident,synthetic:true},journal})});
    v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v?.message||`요청 실패(${r.status})`);}
   else v=await request(`/incidents/${encodeURIComponent(incident.id)}/report-draft`,{});
   setIncDrafts(d=>({...d,[incident.id]:{text:String(v.draft??''),note:String(v.note??'초안')}}));
  }catch(e){setIncDrafts(d=>({...d,[incident.id]:{busy:false,note:e instanceof Error?e.message:'초안을 만들지 못했습니다.'}}));}
 };
 const timer=useRef<number|undefined>(undefined);
 const request=async(path:string,body?:unknown)=>{
  const r=await fetch('/api/operator'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-RainPath-Action':'1'},signal:AbortSignal.timeout(20000),cache:'no-store',credentials:'same-origin',...(body===undefined?{}:{body:JSON.stringify(body)})});
  let result:any;try{result=await r.json();}catch{throw Error('서버 응답을 읽지 못했습니다.');}
  if(!r.ok)throw Error(result?.message||`요청 실패(${r.status})`);return result;
 };
 // 11-27 심사·견학용: 관리자 키가 없으면 실제 자동 접수 사건을 읽기 전용(제보 원문·담당자 이름·메모 가림)으로 불러오고,
 // 누르는 처리는 이 화면에서만 바뀐다(local). 키를 넣으면 기존처럼 서버에 저장한다.
 const [source,setSource]=useState<'public'|'operator'|null>(null);
 const viewer=mode==='live'&&source!=='operator',local=mode==='demo'||viewer;
 const loadPublic=async()=>{setBusy(true);try{const r=await fetch('/api/incidents/public',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});const s=await r.json().catch(()=>null);if(!r.ok||!s)throw Error(s?.message||`조회 실패(${r.status})`);setData(s);setSource('public');}catch(e){setMessage(e instanceof Error?e.message:'조회 실패');}finally{setBusy(false);}};
 const load=async(quiet=false)=>{if(mode!=='live')return;if(token.length<32){if(!quiet)await loadPublic();return;}if(!quiet)setBusy(true);try{const s=await request('/incidents');setData(s);setSource('operator');setMessage(quiet?'':'인증·목록 확인 완료 · 이제 처리 내용이 서버에 저장됩니다');}catch(e){setMessage(e instanceof Error?e.message:'조회 실패');}finally{setBusy(false);}};
 useEffect(()=>{if(mode!=='live')return;if(token.length<32){void loadPublic();return;}void load();timer.current=window.setInterval(()=>void load(true),60_000);return()=>clearInterval(timer.current);},[mode,token.length>=32]);
 const incidents=data?.incidents??[],summary=useMemo(()=>incidentSummary(incidents),[incidents]);
 const sev=(i:Incident)=>i.severity??'medium';
 const visible=incidents.filter(i=>filter==='all'||(filter==='open'?isOpen(i):i.state===filter)).slice().sort((a,b)=>(isOpen(a)?0:1)-(isOpen(b)?0:1)||severityOrder(sev(a))-severityOrder(sev(b))||Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
 const selected=incidents.find(i=>i.id===selectedId)??visible[0]??null;
 useEffect(()=>{if(selected){setAssignee(selected.assignee);setDueAt(selected.dueAt?new Date(Date.parse(selected.dueAt)+9*3600_000).toISOString().slice(0,16):'');}},[selected?.id]);
 const mutate=async(fn:()=>Promise<void>)=>{setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'처리 실패');}finally{setBusy(false);}};
 const change=(state?:IncidentState)=>mutate(async()=>{
  if(!selected)return;if(note.trim().length<2)throw Error('메모를 2자 이상 적어야 기록됩니다.');
  const body={state,assignee,dueAt:dueAt?new Date(dueAt).toISOString():'',note:note.trim(),actor:actor.trim()||DEFAULT_ASSIGNEE};
  if(local){const next=applyIncidentChange(selected,body,Date.now());setData(d=>d&&{...d,incidents:d.incidents.map(i=>i.id===next.id?next:i),journal:[...d.journal,{id:uid(),at:next.updatedAt,actor:body.actor,kind:'manual',text:`${next.title} · ${state&&state!==selected.state?`${selected.state}→${state} · `:''}${body.note}`,incidentId:next.id}]});}
  else{await request('/incidents/'+selected.id,body);await load(true);}
  setNote('');setMessage(state?`${stateLabel(state)}(으)로 기록했습니다.`:'메모를 기록했습니다.');
 });
 // 11-11 시설 확인 결과는 상태를 바꾸지 않는 메모로 남긴다.
 const recordFacility=(item:{kind:FacilityKind;name:string},result:string)=>mutate(async()=>{
  if(!selected)return;const body={note:facilityNote(item,result),actor:actor.trim()||DEFAULT_ASSIGNEE};
  if(local){const next=applyIncidentChange(selected,body,Date.now());setData(d=>d&&{...d,incidents:d.incidents.map(i=>i.id===next.id?next:i),journal:[...d.journal,{id:uid(),at:next.updatedAt,actor:body.actor,kind:'manual',text:`${next.title} · ${body.note}`,incidentId:next.id}]});}
  else{await request('/incidents/'+selected.id,body);await load(true);}
  setMessage(`${item.kind} ${item.name}: ${result} 기록`);
 });
 const addManual=()=>mutate(async()=>{
  const body={...manual,actor:actor.trim()||DEFAULT_ASSIGNEE,assignee};
  if(local){const inc=incidentFromCandidate({key:'manual:'+uid(),source:'manual',severity:body.severity,title:body.title,regionName:body.regionName,evidence:body.evidence,observedAt:new Date().toISOString(),synthetic:true},uid(),Date.now(),assignee);setData(d=>d&&{...d,incidents:[...d.incidents,inc],journal:[...d.journal,{id:uid(),at:inc.createdAt,actor:body.actor,kind:'manual',text:`직접 접수 · ${inc.title}`,incidentId:inc.id}]});}
  else{await request('/incidents',body);await load(true);}
  setManual({title:'',regionName:'',evidence:'',severity:'medium'});setMessage('직접 접수했습니다.');
 });
 const addJournal=()=>mutate(async()=>{
  const body={actor:actor.trim()||DEFAULT_ASSIGNEE,text:journalText.trim()};if(body.text.length<2)throw Error('일지는 2자 이상.');
  if(local)setData(d=>d&&{...d,journal:[...d.journal,{id:uid(),at:new Date().toISOString(),kind:'manual',...body}]});else{await request('/journal',body);await load(true);}
  setJournalText('');setMessage('일지에 기록했습니다.');
 });
 const saveToken=(v:string)=>{setToken(v);try{if(v)sessionStorage.setItem(TOKEN_KEY,v);else sessionStorage.removeItem(TOKEN_KEY);}catch{/* 저장 불가 */}};
 // 날짜별 보고 목록: 사건·일지가 있는 날 + 오늘 + 직접 고른 날. 최신 날이 위, 오늘만 펼침.
 const reportDays=useMemo(()=>{const days=new Set<string>([today]);if(extraDay)days.add(extraDay);for(const i of data?.incidents??[]){days.add(kstDay(i.createdAt));days.add(kstDay(i.updatedAt));}for(const e of data?.journal??[])days.add(kstDay(e.at));return [...days].filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort((a,b)=>b.localeCompare(a)).slice(0,31);},[data,today,extraDay]);
 const journal=(data?.journal??[]).slice().reverse();
 // 11-11 UI 압축(바이브코더 UI 용어 기준): 툴팁·아코디언·드롭다운·스티키 헤더·모달·드로어·토스트·마이크로 인터랙션.
 const journalShown=journal.filter(e=>journalFilter==='all'||(journalFilter==='manual'?e.kind==='manual':e.kind===journalFilter));
 const pickState=(f:'open'|IncidentState|'all')=>{setFilter(f);setTab('board');};
 const openDetail=(id:string)=>{setSelectedId(id);setDrawerOpen(true);};
 const authed=!!data&&mode==='live'&&source==='operator';
 return <section className="incident-board" aria-label="사건 대응 보드">
  <header className="incident-head compact"><div><span className="national-kicker">INCIDENT RESPONSE</span><h2><ClipboardCheck size={22}/>사건 대응 보드 {mode==='demo'&&<span className="control-tag synthetic">{demoLabel?.startsWith('실제')?demoLabel:`합성 시연 · ${demoLabel}`}</span>}{viewer&&<span className="control-tag synthetic">체험 · 저장 안 함</span>}
   <span className="ui-tooltip" tabIndex={0} aria-describedby="incident-rule-tip"><Info size={16} aria-label="자동 접수 기준"/><span role="tooltip" id="incident-rule-tip">자동 접수: 60분 강수 30 mm↑ · 호우·태풍 특보 · 하천 수위·홍수특보 · 침수 재난문자 · 시민 제보. 확인 → 담당 → 조치 요청 → 회신 → 완료, 처리마다 메모 필수. 미확인 자동 사건은 근거 유효시간(강수 3시간·특보 12시간)이 지나면 '자동 종료'로 정리됩니다.</span></span></h2></div></header>
  {mode==='live'&&(authed
   ?<details className="incident-auth-folded"><summary><KeyRound size={15}/>인증됨 · 1분마다 자동 갱신 <span className="incident-auth-actions"><button type="button" className="secondary-button quiet" disabled={busy} onClick={e=>{e.preventDefault();void load();}}><RefreshCw size={14} className={busy?'animate-spin':''}/>{busy?'불러오는 중':'새로고침'}</button><button type="button" className="secondary-button quiet" onClick={e=>{e.preventDefault();saveToken('');setData(null);setSource(null);}}>잠그기</button></span></summary><small>이 탭 세션에만 보관합니다. 서버는 5분마다 자동 접수합니다.</small></details>
   :<><p className="incident-viewer-note" role="note">관리자 키 없이 보는 화면입니다 · 실제 자동 접수 사건(시민 제보 원문·담당자 이름·메모는 가림) · 누른 처리는 이 화면에서만 바뀌고 서버에 저장되지 않아요. <button type="button" className="secondary-button quiet" disabled={busy} onClick={()=>void loadPublic()}><RefreshCw size={14} className={busy?'animate-spin':''}/>새로고침</button></p>
    <details className="incident-auth-key"><summary><KeyRound size={15}/>관리자 키로 실제 저장</summary><OpsFlowIntro kind="incident"/><div className="incident-auth"><KeyRound size={18}/><label>운영자 인증값<input type="password" autoComplete="off" value={token} onChange={e=>saveToken(e.target.value)} placeholder="운영자 인증값 입력"/></label><button className="secondary-button" disabled={busy||token.length<32} onClick={()=>void load()}><RefreshCw size={15} className={busy?'animate-spin':''}/>{busy?'조회 중':'인증·목록 불러오기'}</button><details className="incident-auth-more"><summary>보관·갱신 방식</summary><small>이 탭 세션에만 보관. 1분마다 자동 갱신 · 서버는 5분마다 자동 접수.</small></details></div></details></>)}
  {data&&<>
  <div className="incident-sticky">
   <div className="incident-tabs" role="tablist"><button role="tab" aria-selected={tab==='board'} onClick={()=>setTab('board')}><Siren size={16}/>사건 {summary.open}</button><button role="tab" aria-selected={tab==='journal'} onClick={()=>setTab('journal')}><BookOpen size={16}/>상황 일지 {journal.length}</button><button role="tab" aria-selected={tab==='report'} onClick={()=>setTab('report')}><FileText size={16}/>일일 보고·인수인계</button></div>
   <div className="incident-counts" aria-label="상태별 건수 · 누르면 그 상태만 보기"><button type="button" data-tone="new" aria-pressed={filter==='new'} onClick={()=>pickState('new')}>확인 필요 {summary.counts.new}</button><button type="button" aria-pressed={filter==='checking'} onClick={()=>pickState('checking')}>확인 중 {summary.counts.checking}</button><button type="button" aria-pressed={filter==='requested'} onClick={()=>pickState('requested')}>조치 요청 {summary.counts.requested}</button><button type="button" aria-pressed={filter==='replied'} onClick={()=>pickState('replied')}>회신 {summary.counts.replied}</button><button type="button" data-tone="held" aria-pressed={filter==='held'} onClick={()=>pickState('held')}>보류 {summary.counts.held}</button><button type="button" data-tone="closed" aria-pressed={filter==='closed'} onClick={()=>pickState('closed')}>완료 {summary.counts.closed}</button>{summary.overdue>0&&<b data-tone="overdue">기한 지남 {summary.overdue}</b>}</div>
  </div>
  {tab==='board'&&<div className="incident-layout">
   <aside className="incident-list desk-card"><div className="incident-list-tools"><label className="ui-dropdown">보기<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="open">열린 사건</option>{INCIDENT_STATES.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}<option value="all">전체</option></select></label><button type="button" className="secondary-button" onClick={()=>setManualOpen(true)}><Plus size={15}/>직접 접수</button></div>
    {busy&&!visible.length&&<ul className="incident-skeleton" aria-hidden="true">{[0,1,2].map(n=><li key={n}><span/><span/></li>)}</ul>}
    {!busy&&!visible.length&&<p className="incident-empty">해당 상태의 사건이 없습니다. 비어 있다고 안전한 것은 아닙니다.</p>}
    <ul>{visible.map(i=><li key={i.id}><button className={`incident-item${selected?.id===i.id?' active':''}`} data-state={i.state} data-source={i.source} data-severity={sev(i)} onClick={()=>openDetail(i.id)}><span className="incident-item-top"><em><i className="incident-severity" data-severity={sev(i)}>{SEVERITY_LABEL[sev(i)]}</i>{stateLabel(i.state)}</em><small>{SOURCE_LABEL[i.source]}{i.caseTag?' · '+i.caseTag:i.synthetic?' · 가상':''} · {kst(i.observedAt)}</small></span><strong>{i.title}</strong><span className="incident-item-meta">{i.regionName}{i.dueAt?` · 기한 ${kst(i.dueAt)}`:''}</span></button></li>)}</ul>
   </aside>
   <section className={`incident-detail desk-card ui-drawer${drawerOpen?' open':''}`} aria-label="사건 상세">{selected?<>
    <button type="button" className="ui-drawer-close" aria-label="상세 닫기" onClick={()=>setDrawerOpen(false)}>✕</button>
    <header className="incident-title-box" data-severity={sev(selected)}><div className="incident-title-tags"><i className="incident-severity" data-severity={sev(selected)}>{SEVERITY_LABEL[sev(selected)]}</i><span className="incident-source" data-source={selected.source}>{SOURCE_LABEL[selected.source]}{selected.caseTag?` · ${selected.caseTag}`:selected.synthetic?' · 합성 시연':''}</span><b className="incident-title-state" data-state={selected.state}>{stateLabel(selected.state)}</b></div><h3>{selected.title}</h3><p>{selected.regionName} · 관측 {kst(selected.observedAt)} · 접수 {kst(selected.createdAt)} · 담당 {selected.assignee}{selected.dueAt?` · 기한 ${kst(selected.dueAt)}`:''}</p></header>
    <details className="incident-evidence ui-accordion"><summary><strong>근거</strong> <span className="incident-evidence-peek">{selected.evidence}</span></summary><p>{selected.evidence}</p></details>
    {selected.state!=='closed'&&<FacilityCheckPanel incident={selected} busy={busy} record={recordFacility}
     load={!local?()=>request(`/incidents/${selected.id}/facilities`):undefined}
     demo={local?{center:null,region:selected.regionName,items:[],steps:FACILITY_STEPS,limits:mode==='demo'?'합성 시연: 주변 시설 지도 검색은 운영 화면에서만 합니다.':'체험: 주변 시설 지도 검색은 관리자 키를 넣은 뒤에 합니다.',fetchedAt:new Date().toISOString()}:undefined}/>}
    <div className="incident-form">
     <label>메모 (필수) <textarea rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="확인한 내용 · 누구에게 무엇을 요청했는지 · 회신 내용"/></label>
     <div className="incident-actions">{INCIDENT_STATES.filter(s=>canTransition(selected.state,s.id)).map(s=><button key={s.id} data-state={s.id} disabled={busy||note.trim().length<2} onClick={()=>void change(s.id)}>{busy?'기록 중…':s.label}</button>)}<button className="quiet" disabled={busy||note.trim().length<2} onClick={()=>void change()}>메모만 추가</button></div>
     <details className="ui-accordion"><summary><UserRound size={14}/>담당자·기한·처리자 바꾸기 <small>현재 담당 {assignee}{dueAt?` · 기한 ${dueAt.replace('T',' ')}`:''}</small></summary><div className="incident-form-row"><label>담당자<input value={assignee} onChange={e=>setAssignee(e.target.value)}/></label><label><Clock3 size={14}/>기한<input type="datetime-local" value={dueAt} onChange={e=>setDueAt(e.target.value)}/></label><label>처리자<input value={actor} onChange={e=>setActor(e.target.value)}/></label></div></details>
     <small>메모 없이는 상태를 바꿀 수 없습니다. 실제 문자 발송·기관 통보는 이 화면이 대신하지 않습니다.</small></div>
    <details className="incident-history ui-accordion"><summary><strong>처리 이력 {selected.history.length}</strong> <small>최근: {kst(selected.history[selected.history.length-1]?.at)} {selected.history[selected.history.length-1]?.note}</small></summary><ol>{selected.history.slice().reverse().map((h,i)=><li key={i}><time>{kst(h.at)}</time><b data-state={h.state}>{stateLabel(h.state)}</b><span>{h.actor} · {h.note}{h.assignee?` · 담당 ${h.assignee}`:''}{h.dueAt?` · 기한 ${kst(h.dueAt)}`:''}</span></li>)}</ol></details>
    <div className="incident-report-draft"><button type="button" className="secondary-button draft-button" disabled={incDrafts[selected.id]?.busy} onClick={()=>void makeIncidentDraft(selected)}>{incDrafts[selected.id]?.busy?'작성 중…':selected.state==='closed'?'✨ 사건 종료 보고서 초안':'✨ 사건 중간 보고서 초안'}</button>
     {incDrafts[selected.id]?.text!==undefined&&<div className="report-draft"><div className="report-draft-head"><b>사건 보고서 초안</b><small>{incDrafts[selected.id].note}</small><button className="secondary-button" onClick={()=>{void navigator.clipboard?.writeText(incDrafts[selected.id].text??'');setMessage('초안을 복사했습니다.');}}>복사</button></div>
      <textarea aria-label="사건 보고서 초안" rows={12} value={incDrafts[selected.id].text} onChange={e=>setIncDrafts(d=>({...d,[selected.id]:{...d[selected.id],text:e.target.value}}))}/></div>}
     {incDrafts[selected.id]?.text===undefined&&incDrafts[selected.id]?.note&&<small role="status">{incDrafts[selected.id].note}</small>}</div>
   </>:<p className="incident-empty">왼쪽에서 사건을 선택하세요.</p>}</section>
   {drawerOpen&&<button type="button" className="ui-drawer-scrim" aria-label="상세 닫기" onClick={()=>setDrawerOpen(false)}/>}
  </div>}
  {tab==='journal'&&<section className="incident-journal desk-card"><header className="incident-journal-head"><h3><BookOpen size={18}/>상황 일지</h3><label className="ui-dropdown">종류<select value={journalFilter} onChange={e=>{setJournalFilter(e.target.value as typeof journalFilter);setJournalLimit(30);}}><option value="all">전체 {journal.length}</option><option value="manual">운영자 메모</option><option value="auto">자동 접수</option><option value="system">시스템</option></select></label></header>
   <div className="incident-journal-add"><label>작성자<input value={actor} onChange={e=>setActor(e.target.value)}/></label><label>메모<input value={journalText} onChange={e=>setJournalText(e.target.value)} placeholder="예: 20:30 재난상황실에 고현동 상황 유선 전달"/></label><button className="primary-button" disabled={busy||journalText.trim().length<2} onClick={()=>void addJournal()}>{busy?'기록 중…':'기록'}</button></div>
   <ol>{journalShown.slice(0,journalLimit).map(e=><li key={e.id} data-kind={e.kind}><time>{kst(e.at)}</time><em>{e.kind==='auto'?'자동':e.kind==='system'?'시스템':e.actor}</em><span>{e.text}</span></li>)}{!journalShown.length&&<li className="incident-empty">아직 기록이 없습니다.</li>}</ol>
   {journalShown.length>journalLimit&&<button type="button" className="secondary-button incident-more" onClick={()=>setJournalLimit(n=>n+50)}>더 보기 ({journalShown.length-journalLimit}건 남음)</button>}</section>}
  {tab==='report'&&data&&<section className="incident-report desk-card"><header className="incident-report-head"><h3><FileText size={18}/>일일 상황보고 · 교대 인수인계 <span className="ui-tooltip" tabIndex={0}><Info size={15} aria-label="보고서 안내"/><span role="tooltip">날짜별로 접어 두고 오늘 것만 펼칩니다. 각 날짜 안에서 인쇄하면 그날 보고서만 출력됩니다.</span></span></h3><label className="ui-dropdown">다른 날짜<input type="date" value={extraDay} onChange={e=>setExtraDay(e.target.value)}/></label></header>
   <div className="incident-report-days">{reportDays.map(day=>{const r=dailyReport(data.incidents,data.journal,day);const empty=!r.createdCount&&!r.closedCount&&!r.entries.length;return <details key={day} className="incident-report-day" open={day===today} data-empty={empty}><summary><span className="incident-report-date">{day}{day===today?' · 오늘':''}</span><span className="incident-report-counts"><b data-tone="new">신규 {r.createdCount}</b><b data-tone="closed">완료 {r.closedCount}</b><b>일지 {r.entries.length}</b>{day===today&&<b data-tone="open">열린 사건 {r.openCount}</b>}</span></summary>
    <div className="incident-report-body"><div className="incident-report-tools"><button className="secondary-button" onClick={()=>window.print()}>이 날짜 인쇄 / PDF</button><button className="secondary-button draft-button" disabled={drafts[day]?.busy} onClick={()=>void makeDraft(day,r)}>{drafts[day]?.busy?'작성 중…':'✨ AI 보고서 초안'}</button></div>
     {drafts[day]?.text!==undefined&&<div className="report-draft"><div className="report-draft-head"><b>보고서 초안</b><small>{drafts[day].note}</small><button className="secondary-button" onClick={()=>{void navigator.clipboard?.writeText(drafts[day].text??'');setMessage('초안을 복사했습니다.');}}>복사</button></div>
      <textarea aria-label="보고서 초안" rows={10} value={drafts[day].text} onChange={e=>setDrafts(d=>({...d,[day]:{...d[day],text:e.target.value}}))}/></div>}
     <h4>침수벨 관제 일일 상황보고 — {r.day}{mode==='demo'?' (합성 시연)':''}</h4>
     <table><tbody><tr><th>신규 접수</th><td>{r.createdCount}건 (강수 {r.bySource.rain} · 특보 {r.bySource.warning} · 하천 {r.bySource.river??0} · 재난문자 {r.bySource.alert} · 제보 {r.bySource.report} · 직접 {r.bySource.manual})</td></tr><tr><th>완료</th><td>{r.closedCount}건</td></tr>{day===today&&<tr><th>현재 열린 사건</th><td>{r.openCount}건</td></tr>}</tbody></table>
     {day===today&&<details className="ui-accordion" open><summary><h5>인수인계 — 열린 사건 {r.open.length}건</h5></summary>{r.open.length?<ul>{r.open.slice().sort((a,b)=>severityOrder(sev(a))-severityOrder(sev(b))).map(i=>{const last=i.history[i.history.length-1];return <li key={i.id} data-severity={sev(i)}><i className="incident-severity" data-severity={sev(i)}>{SEVERITY_LABEL[sev(i)]}</i> <b>[{stateLabel(i.state)}]</b> {i.title} · {i.regionName} · 담당 {i.assignee}{i.dueAt?` · 기한 ${kst(i.dueAt)}`:''}<br/><small>마지막 처리 {kst(last.at)} {last.actor}: {last.note}</small></li>;})}</ul>:<p>열린 사건 없음. 자료 미수신·미접수는 안전을 뜻하지 않습니다.</p>}</details>}
     {r.created.length>0&&day!==today&&<details className="ui-accordion"><summary><h5>그날 접수된 사건 {r.created.length}건</h5></summary><ul>{r.created.map(i=><li key={i.id}><i className="incident-severity" data-severity={sev(i)}>{SEVERITY_LABEL[sev(i)]}</i> <b>[{stateLabel(i.state)}]</b> {i.title} · {i.regionName}</li>)}</ul></details>}
     <details className="ui-accordion"><summary><h5>일지 {r.entries.length}건</h5></summary>{r.entries.length?<ol>{r.entries.map(e=><li key={e.id}>{kst(e.at)} · {e.kind==='auto'?'자동':e.kind==='system'?'시스템':e.actor} · {e.text}</li>)}</ol>:<p>기록 없음.</p>}</details>
     <p className="incident-report-foot">보조 판단 기록이며 침수 확률·공식 경보·대피명령이 아닙니다. 공식 재난문자·현장 통제가 우선합니다.</p>
    </div></details>;})}</div></section>}
  </>}
  {mode==='live'&&!data&&<p className="incident-empty">{busy?'사건 목록을 불러오는 중입니다.':'사건 목록을 불러오지 못했습니다. 새로고침을 눌러 주세요.'}</p>}
  {manualOpen&&<div className="ui-modal-backdrop" onClick={()=>setManualOpen(false)}><div className="ui-modal" role="dialog" aria-modal="true" aria-labelledby="manual-title" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape')setManualOpen(false);}}>
   <header><h3 id="manual-title"><Plus size={16}/>직접 접수</h3><button type="button" className="ui-drawer-close" aria-label="닫기" onClick={()=>setManualOpen(false)}>✕</button></header>
   <label>제목<input autoFocus value={manual.title} onChange={e=>setManual({...manual,title:e.target.value})} placeholder="예: 고현동 ○○사거리 침수 신고 전화"/></label><label>심각도<select value={manual.severity} onChange={e=>setManual({...manual,severity:e.target.value as IncidentSeverity})}><option value="high">심각 · 바로 확인</option><option value="medium">주의</option><option value="low">참고</option></select></label><label>지역<input value={manual.regionName} onChange={e=>setManual({...manual,regionName:e.target.value})} placeholder="경상남도 거제시 고현동"/></label><label>근거·내용<textarea value={manual.evidence} onChange={e=>setManual({...manual,evidence:e.target.value})} rows={3} placeholder="누가·언제·무엇을 알렸는지 (연락처는 적지 않음)"/></label>
   <div className="ui-modal-actions"><button type="button" className="secondary-button" onClick={()=>setManualOpen(false)}>취소</button><button className="primary-button" disabled={busy||manual.title.trim().length<2||manual.regionName.trim().length<1||manual.evidence.trim().length<2} onClick={()=>void addManual().then(()=>setManualOpen(false))}>{busy?'접수 중…':'접수'}</button></div>
  </div></div>}
  {message&&<p role="status" className="ui-toast">{message}</p>}
 </section>;
}
