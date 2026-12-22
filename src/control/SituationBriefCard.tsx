import React,{useEffect,useState} from 'react';
import {Sparkles,RefreshCw} from 'lucide-react';
import {ruleBrief,type SituationBrief,type SituationFacts} from '../domain/situationBrief';
import './situation-1123.css';
import {RiskOpinionCard} from './RiskOpinionCard';
import type {OpinionStatus} from '../domain/riskOpinion';
// 11-23 관제 "AI 상황 요약": 지역 근거를 3줄 + 먼저 확인할 것 1줄로. 단계는 규칙 보조지수, AI는 설명만. 실패하면 규칙 요약.
export function SituationBriefCard({facts,point,onOpinion}:{facts:SituationFacts;point?:{lat:number;lng:number};onOpinion?:(s:OpinionStatus|null)=>void}){
 const key=JSON.stringify(facts);
 const [brief,setBrief]=useState<SituationBrief|null>(null),[busy,setBusy]=useState(false),[at,setAt]=useState(''),[again,setAgain]=useState(0);
 // 11-23 Codex 지적: 지역이 바뀌면 이전 지역 요약이 남았다 → 새 입력의 규칙 요약을 바로 보여 주고 AI 정리로 바꾼다.
 useEffect(()=>{const controller=new AbortController();setBusy(true);setBrief(ruleBrief(JSON.parse(key)));setAt('');
  // 화면 자료가 연달아 바뀔 때 한 번만 묻는다.
  const timer=window.setTimeout(()=>{fetch('/api/situation-brief',{method:'POST',headers:{'Content-Type':'application/json','X-RainPath-Action':'1'},credentials:'same-origin',signal:controller.signal,body:JSON.stringify({facts:JSON.parse(key)})})
   .then(r=>r.ok?r.json():null).then(v=>{if(controller.signal.aborted)return;setBrief(v?.brief??ruleBrief(JSON.parse(key)));setAt(v?.checkedAt??new Date().toISOString());})
   .catch(()=>{if(!controller.signal.aborted)setBrief(ruleBrief(JSON.parse(key)));}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});},900);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[key,again]);
 const time=at?new Date(at).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}):'';
 return <><section className="desk-card situation-brief" aria-live="polite">
  {/* 11-24 개선안 4: AI가 쓴 요약인지 규칙 요약인지 제목부터 구분한다. AI는 설명·제안이고 판정이 아니다. */}
  <header><h2><Sparkles size={18}/>{brief&&brief.source!=='ai'&&!busy?'규칙 요약':'AI 상황 요약'}</h2><span className={'situation-source '+(brief?.source??'')}>{busy?'정리 중':brief?.source==='ai'?'AI 설명·제안 · 판정 아님':'규칙으로 정리'}</span>
   <button type="button" onClick={()=>setAgain(n=>n+1)} disabled={busy} aria-label="상황 요약 다시 받기"><RefreshCw size={14} className={busy?'animate-spin':''}/>다시</button></header>
  {brief?<><ol>{brief.lines.map((l,i)=><li key={i}>{l}</li>)}</ol><p className="situation-check"><b>먼저 확인</b> {brief.check}</p></>:<p className="situation-wait">강수·하천·침수 예상 구역·재난문자를 모아 정리하고 있어요</p>}
  <small>위험 단계는 규칙 보조지수가 정하고, AI는 근거를 정리만 합니다 · 확정은 담당자{time?` · ${time} 정리`:''}</small>
 </section>
 {/* 12-07 본선 위원 C: 핵심 판단에 AI → 규칙 단계 옆에 AI가 따로 본 단계를 붙여 비교 */}
 <RiskOpinionCard facts={facts} point={point} onStatus={onOpinion}/></>;
}
