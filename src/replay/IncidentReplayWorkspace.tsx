import React,{useEffect,useMemo,useState} from 'react';
import {ArrowLeft,ArrowRight,Clock3,ExternalLink,History,MessageSquare,Pause,Play,Radio,RotateCcw} from 'lucide-react';
import {SEVERITY_LABEL,SOURCE_LABEL} from '../domain/incidentRules';
import {advanceReplay,buildReceptions,combineReplayCases,durationLabel,firstReception,LEAD_CAUTION,needsReview,REPLAY_BANNER,replayBounds,replaySkipReason,replayTime,receptionsThrough,type HistoricalBundle,type HistoricalCase,type ReplayKind,type RuleVersion} from '../domain/incidentReplay';
import './incident-replay.css';
import {ControlTopbar} from '../control/ControlTopbar';

const kinds:{id:ReplayKind;label:string}[]=[{id:'warning',label:'기상 특보'},{id:'river',label:'하천'},{id:'alert',label:'재난문자'},{id:'call',label:'신고'},{id:'control',label:'통제'},{id:'fact',label:'현장 피해'},{id:'rain',label:'강수'}];
const inputTime=(n:number)=>new Date(n+9*3600000).toISOString().slice(0,16);
function TimeAxis({event,cursor,onSeek}:{event:HistoricalCase;cursor:number;onSeek:(n:number)=>void}){
 const {start,end}=replayBounds(event),x=(t:number)=>100*(t-start)/Math.max(1,end-start);
 return <div className="ir-axis" aria-label="출처 기록 시간축">
  <div className="ir-axis-track"><div className="ir-cursor" style={{left:`${x(cursor)}%`}}/><span className="ir-axis-start">{replayTime(start)}</span><span className="ir-axis-end">{replayTime(end)}</span>
   {event.onset&&<div className="ir-onset" style={{left:`${x(Date.parse(event.onset.at))}%`}} title={event.onset.label}><span>피해 기준</span></div>}
   {kinds.map(k=><div className="ir-axis-lane" key={k.id} data-kind={k.id}><span className="ir-lane-name">{k.label}</span>{event.timeline.map((e,i)=>e.kind===k.id?<button key={i} className="ir-event-dot" data-future={Date.parse(e.at)>cursor} style={{left:`${x(Date.parse(e.at))}%`}} aria-label={`${replayTime(e.at)} ${k.label}: ${e.text}`} title={`${replayTime(e.at)} ${e.text}`} onClick={()=>onSeek(Date.parse(e.at))}/>:null)}</div>)}
  </div>
 </div>;
}
export function IncidentReplayWorkspace(){
 const [bundle,setBundle]=useState<HistoricalBundle|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const [caseId,setCaseId]=useState(()=>new URLSearchParams(window.location.search).get('event')??'osong-2023');
 // 11-29 정리: '보강 전/후' 비교는 개발용이라 화면에서 뺐다. 현재 규칙(보강 후)만 재생한다.
 const [cursor,setCursor]=useState<number|null>(null),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(600);
 const version:RuleVersion='after';
 const [timeDraft,setTimeDraft]=useState(''),[timeError,setTimeError]=useState('');
 useEffect(()=>{const controller=new AbortController();setError('');Promise.all(['/data/incident-replay.v1.json','/data/geoje-replay.v1.json'].map(async url=>{const r=await fetch(url,{signal:controller.signal});if(!r.ok)throw Error('보존 자료를 불러오지 못했습니다.');return r.json();})).then(([history,geoje])=>setBundle(combineReplayCases(history,geoje))).catch(e=>{if(e.name!=='AbortError')setError(e.message);});return()=>controller.abort();},[retry]);
 const event=bundle?.events.find(e=>e.id===caseId)??bundle?.events[0];
 const bounds=useMemo(()=>event?replayBounds(event):{start:0,end:0},[event]);
 const now=cursor??bounds.start;
 const after=useMemo(()=>event&&bundle?buildReceptions(event,bundle.sources,version):[],[event,bundle]);
 const receptions=useMemo(()=>receptionsThrough(after,now),[after,now]);
 const receivedEvents=new Set(receptions.map(r=>r.eventIndex));
 const firstHigh=firstReception(receptions,undefined,true);
 const elapsed=firstHigh&&event?.onset?Date.parse(event.onset.at)-Date.parse(firstHigh.event.at):null;
 useEffect(()=>{if(!playing||!event)return;let last=performance.now();const timer=window.setInterval(()=>{const tick=performance.now(),elapsed=tick-last;last=tick;setCursor(c=>advanceReplay(c??bounds.start,elapsed,speed,bounds.end));},200);return()=>clearInterval(timer);},[playing,speed,event,bounds]);
 useEffect(()=>{if(now>=bounds.end)setPlaying(false);},[now,bounds.end]);
 useEffect(()=>{const pause=()=>{if(document.hidden)setPlaying(false);};document.addEventListener('visibilitychange',pause);return()=>document.removeEventListener('visibilitychange',pause);},[]);
 const seek=(at:number)=>{setPlaying(false);setCursor(Math.max(bounds.start,Math.min(bounds.end,at)));setTimeError('');};
 const changeCase=(id:string)=>{setPlaying(false);setCursor(null);setCaseId(id);setTimeDraft('');setTimeError('');};
 if(!bundle||!event)return <><ControlTopbar current="replay" mode="과거 사건" nationalActive={false}/><main className="ir-shell"><div className="ir-banner"><History size={18}/>{REPLAY_BANNER}</div><section className="ir-panel ir-loading"><h1>과거 사건 재생</h1><p role="status">{error||'보존된 시간축을 불러오고 있습니다.'}</p>{error&&<button onClick={()=>setRetry(v=>v+1)}>다시 불러오기</button>}<a href="/dashboard">관제 웹으로</a></section></main></>;
 const seenTimeline=event.timeline.map((e,i)=>({e,i})).filter(({e})=>Date.parse(e.at)<=now);
 return <><ControlTopbar current="replay" mode="과거 사건" nationalActive={false}/><div className="ir-shell">
  <div className="ir-banner"><History size={18}/><strong>{REPLAY_BANNER}</strong><span>화면에서만 재생 · 저장 안 함</span></div>
  <header className="ir-header"><div><p>데이터 모드 · 과거 사건</p><h1>과거 사건 재생</h1></div></header>
  <main className="ir-main">
   <section className="ir-panel ir-toolbar" aria-label="사건 선택"><label>재현 사건<select value={event.id} onChange={e=>changeCase(e.target.value)}>{bundle.events.map(c=><option value={c.id} key={c.id}>{c.title}</option>)}</select></label><p>‘심각·주의·참고’는 <b>사람이 먼저 볼 순서</b>입니다.</p></section>
   {event.id==='umyeonsan-2011'&&<div className="ir-scope">참고: 산사태(침수 범위 밖) · 강수 규칙 반응만 비교합니다.</div>}
   <section className="ir-panel ir-timeline"><div className="ir-panel-heading"><div><p className="ir-eyebrow">재생 시각 · 한국 표준시 KST</p><h2 className="ir-clock" data-testid="replay-clock">{replayTime(now)}</h2></div><div className="ir-transport"><button className="ir-reset" onClick={()=>seek(bounds.start)} aria-label="처음으로"><RotateCcw size={18}/></button><button className="ir-play" onClick={()=>{if(now>=bounds.end)setCursor(bounds.start);setPlaying(v=>!v);}}>{playing?<Pause size={18}/>:<Play size={18}/>} {playing?'일시정지':'재생'}</button><label><span className="ir-sr">배속</span><select aria-label="재생 배속" value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={60}>×60 · 1초에 1분</option><option value={600}>×600 · 1초에 10분</option></select></label></div></div>
    <TimeAxis event={event} cursor={now} onSeek={seek}/>
    <input className="ir-slider" type="range" min={bounds.start} max={bounds.end} step={1000} value={now} onChange={e=>seek(Number(e.target.value))} aria-label="재생 시각 이동" aria-valuetext={replayTime(now)}/>
    <div className="ir-seek"><label>특정 시각 <input type="datetime-local" aria-label="이동할 KST 시각" min={inputTime(bounds.start)} max={inputTime(bounds.end)} value={timeDraft||inputTime(now)} onChange={e=>setTimeDraft(e.target.value)}/></label><button onClick={()=>{const at=Date.parse((timeDraft||inputTime(now))+':00+09:00');if(!Number.isFinite(at)||at<bounds.start||at>bounds.end){setTimeError('보존된 시간 범위 안에서 선택하세요.');return;}seek(at);}}>이동</button><button onClick={()=>{const next=event.timeline.find(e=>Date.parse(e.at)>now);if(next)seek(Date.parse(next.at));}} disabled={now>=bounds.end}>다음 기록 <ArrowRight size={15}/></button><button className="ir-onset-button" disabled={!event.onset} onClick={()=>event.onset&&seek(Date.parse(event.onset.at))}>피해 기준시각으로</button></div>{timeError&&<p role="alert">{timeError}</p>}
   </section>
   <div className="ir-grid">
    <section className="ir-panel ir-board"><div className="ir-panel-heading"><div><p className="ir-eyebrow">현재 시각까지의 규칙 반응</p><h2><Radio size={21}/>자동 접수 후보 <span>{receptions.length}</span></h2></div><div className="ir-counts"><b>심각 {receptions.filter(r=>r.candidate.severity==='high').length}</b><span>주의 {receptions.filter(r=>r.candidate.severity==='medium').length}</span></div></div>
     <div className="ir-candidates" data-testid="replay-candidates">{receptions.length?receptions.slice().reverse().map(r=><article className="ir-candidate" key={`${r.eventIndex}:${r.candidate.key}`} data-severity={r.candidate.severity}><div className="ir-candidate-top"><strong className="ir-severity">{SEVERITY_LABEL[r.candidate.severity]}</strong><span>{r.candidate.source==='report'?'문헌에 기록된 신고':SOURCE_LABEL[r.candidate.source]}</span>{r.needsReview&&<em className="ir-review">확인 필요</em>}<time>{replayTime(r.event.at)}</time></div><h3>{r.candidate.title}</h3><p>{r.event.text}</p><details><summary>근거·해석 보기</summary><p>{r.candidate.evidence}</p><a href={r.source.url} target="_blank" rel="noreferrer">출처 {r.event.src} · {r.source.title}<ExternalLink size={13}/></a>{r.candidate.source==='river'&&<p>오송 문헌의 특정 관측소–지하차도 연결만 적용. 실시간 유역 검증을 대체하지 않습니다.</p>}{r.candidate.source==='alert'&&<p>보존된 문헌 요약 입력이며 당시 발송 원응답을 복원한 것이 아닙니다.</p>}</details></article>):<div className="ir-empty"><Clock3 size={30}/><h3>이 시각까지 접수 후보가 없습니다.</h3><p>근거가 없는 신호는 접수하지 않습니다. 안전하다는 뜻은 아닙니다.</p></div>}</div>
    </section>
    <aside className="ir-sidebar"><section className="ir-panel ir-lead"><p className="ir-eyebrow">공개 기록의 시각 차이 · 소급 적용</p><h2>첫 ‘심각’ 접수 →<br/>피해 기준시각까지</h2>{/* 11-24 개선안 10: 큰 숫자가 예측 성과로 읽히지 않게 숫자 바로 옆에 성격을 붙인다. */}<div className="ir-lead-row"><strong className="ir-lead-value">{elapsed===null?'산출 전 / 불가':durationLabel(elapsed)}</strong><span className="ir-lead-tag">지금 규칙을 과거 기록에 소급 적용한 기록 시각 차이<b>예측 성과 아님</b></span></div><dl><div><dt>첫 ‘심각’ 접수</dt><dd>{firstHigh?replayTime(firstHigh.event.at):'현재 시각까지 없음'}</dd></div><div><dt>피해 기준시각</dt><dd>{event.onset?replayTime(event.onset.at):'미확인'}</dd></div></dl>{event.onset&&<p className="ir-onset-note">{event.onset.label}{needsReview(event.onset,bundle.sources[event.onset.src])&&<em className="ir-review">확인 필요</em>}<a href={bundle.sources[event.onset.src].url} target="_blank" rel="noreferrer">출처 {event.onset.src} ↗</a></p>}{firstHigh?.event.kind==='warning'&&<p className="ir-caution">{LEAD_CAUTION}</p>}</section>
    </aside>
   </div>
   <section className="ir-panel ir-records"><div className="ir-panel-heading"><h2><History size={20}/>원자료 시간축 · {seenTimeline.length}건</h2><span>시각 미확인 자료·미래 기록은 접수에 사용하지 않음</span></div><details open={!event.archive}><summary>현재 시각까지 기록 보기 {event.archive?'· 최근 80건':''}</summary><ol>{seenTimeline.slice(event.archive?-80:0).map(({e,i})=><li key={i} data-kind={e.kind}><time>{replayTime(e.at)}</time><span className="ir-kind">{kinds.find(k=>k.id===e.kind)?.label}</span><div><p>{e.text} {needsReview(e,bundle.sources[e.src])&&<em className="ir-review">확인 필요</em>}</p><small>{receivedEvents.has(i)?'규칙에 따라 접수 후보 생성':replaySkipReason(event,e,version)}</small></div><a href={bundle.sources[e.src].url} target="_blank" rel="noreferrer">출처 {e.src} ↗</a></li>)}</ol></details></section>
   <section className="ir-panel ir-gaps"><h2><MessageSquare size={20}/>자료 한계</h2><ul>{event.gaps.map(g=><li key={g}>{g}</li>)}</ul><p>실제 사고 당시 침수벨이 운영되었다는 뜻이 아니며, 자료가 없다고 위험이 없었다는 뜻도 아닙니다.</p></section>
  </main><footer className="ir-footer">침수벨 · RainPath / 과거 사건 재현 · 외부 발송·실시간 저장 없음</footer>
 </div></>;
}
