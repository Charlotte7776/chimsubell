import {OperatorReportMedia} from './OperatorReportMedia';
import React, { useEffect, useRef, useState } from 'react';
import { type CitizenReport, reportStatus, type FacilityCheck } from '../domain/operations';
import { localInputTime } from './CitizenReport';
import { RequestSession } from '../services/requestSession';
import { BrandLogo } from './BrandLogo';
import { BRAND } from '../domain/brand';
import { OpsFlowIntro } from '../control/OpsFlowIntro';
import { ControlTopbar } from '../control/ControlTopbar';
import { ControlReviews } from '../control/ControlReviews';

type OperatorData = {revision:number;reports:CitizenReport[];facilities:FacilityCheck[];controls:Array<{id:string;zone:{name:string};validUntil:string}>};
export function OperationsWorkspace() {
  const resources=new URLSearchParams(window.location.search).get('tools')==='resources';
  const [token,setToken] = useState(''), [data,setData] = useState<OperatorData|null>(null), [message,setMessage] = useState(''), [busy,setBusy] = useState(false);
  const [facilityId,setFacilityId] = useState(''), [operation,setOperation] = useState('unknown'), [access,setAccess] = useState('unknown'), [remaining,setRemaining] = useState(''), [source,setSource] = useState('');
  const [checkedAt,setCheckedAt] = useState(localInputTime), [until,setUntil] = useState(()=>localInputTime(Date.now()+30*60000)), [entranceLat,setEntranceLat] = useState(''), [entranceLng,setEntranceLng] = useState('');
  const session=useRef(new RequestSession()),locked=useRef(false);
  useEffect(()=>()=>session.current.invalidate(),[]);
  const replaceToken=(value='')=>{
    session.current.invalidate();locked.current=false;
    setToken(value);setData(null);setMessage('');setBusy(false);
    setFacilityId('');setOperation('unknown');setAccess('unknown');setRemaining('');setSource('');setEntranceLat('');setEntranceLng('');
  };
  type OperatorRequest=(path:string,body?:unknown)=>Promise<any>;
  const action = async(fn:(request:OperatorRequest)=>Promise<void>) => {
    if(locked.current)return;
    const scope=session.current.begin();locked.current=true;setBusy(true);setMessage('');
    let wrote=false;
    const request:OperatorRequest=async(path,body)=>{
      if(!scope.isCurrent())throw new Error('검토 화면이 잠겼습니다.');
      const response=await fetch('/api/operator'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-RainPath-Action':'1'},signal:AbortSignal.any([scope.signal,AbortSignal.timeout(15000)]),cache:'no-store',credentials:'same-origin',...(body===undefined?{}:{body:JSON.stringify(body)})});
      let result:any;try{result=await response.json();}catch{throw new Error('서버 응답 형식을 확인할 수 없습니다. 재인증 후 목록을 확인하세요.');}
      if(!scope.isCurrent())throw new Error('검토 화면이 잠겼습니다.');
      if(!response.ok)throw new Error(response.status>=500?'서버 처리 결과를 확인할 수 없습니다. 재인증 후 목록을 확인하세요.':result.message||'검토 요청 실패');
      if(body!==undefined)wrote=true;
      return result;
    };
    try{await fn(request);const result=await request('');if(scope.isCurrent()){setData(result);setMessage(wrote?'서버 저장·새 목록 확인 완료':'인증·목록 확인 완료');}}
    catch(error){if(scope.isCurrent())setMessage(error instanceof Error?error.message:'실패');}
    finally{if(scope.isCurrent()){locked.current=false;setBusy(false);}scope.dispose();}
  };
  // 11-24 개선안 7: 관제 웹과 같은 네이비 머리줄(다른 서비스처럼 보이지 않게) + 인증 전 처리 흐름.
  return <><ControlTopbar current={resources?'more':'reviews'} mode="평상시"/>
    <div className="operations-workspace"><header><span className="eyebrow">CONTROL CENTER</span><h1>{resources?'시설·공식 도형 관리':'시민 제보 검토'}</h1><p>자동 승인하지 않습니다. 근거·시각·범위를 확인한 내용만 반영하세요.</p></header>
    {/* 11-27 심사·견학용: 관리자 키 없이도 제보 검토 흐름을 눌러 볼 수 있게 가상 제보 체험을 먼저 보여 준다(저장 안 함). 실제 제보 원문·사진은 키가 있어야 본다. */}
    {!data&&!resources&&<section className="workspace-card operations-trial"><p className="incident-viewer-note" role="note">관리자 키 없이 보는 체험입니다 · 아래는 가상 제보이고, 누른 검토는 이 화면에서만 바뀌어요. 실제 시민 제보 원문·사진은 개인정보라 관리자 키를 넣어야 봅니다.</p><ControlReviews region="거제시"/></section>}
    {!data&&!resources&&<OpsFlowIntro kind="report"/>}
    <section className="workspace-card operations-form"><h2>{!data&&!resources?'관리자 키로 실제 검토':'운영자 인증'}</h2><label>검토 전용 인증값<input type="password" autoComplete="off" value={token} onChange={e=>replaceToken(e.target.value)}/></label><details className="ops-auth-more"><summary>인증값 보관 방식</summary><p>인증값은 이 화면의 메모리에서만 사용하며 URL·브라우저 저장소에 보관하지 않습니다. API 키나 서버 개인키가 아닙니다. 잠그기를 눌러도 이미 전달된 저장 요청은 취소되지 않을 수 있으므로 재인증 후 목록을 확인하세요.</p></details><div className="operations-buttons"><button disabled={busy||token.length<32} className="primary-button" onClick={()=>void action(async()=>{})}>인증·목록 불러오기</button><button className="secondary-button" onClick={()=>replaceToken()}>잠그기</button></div></section>
    {message&&<p role="status" className="inline-warning">{message}</p>}
    {data&&<>{!resources&&<section className="workspace-card"><div className="section-heading"><h2>시민 제보 검토</h2><span>저장 버전 {data.revision}</span></div><p>만료된 제보는 지도·경로에서 자동 제외됩니다. 원문은 공개되지 않으며, 공개 요약은 별도로 작성합니다.</p>{!data.reports.length&&<p className="empty-state">접수된 제보가 없습니다.</p>}<ReportLists reports={data.reports} render={report=><ReportReview key={report.id} report={report} token={token} busy={busy} review={(body)=>action(async(request)=>{await request('/reports/'+report.id,body);})}/>}/></section>}
    {resources&&<><section className="workspace-card operations-form"><h2>시설 확인 정보 등록</h2><p>등록 정원과 별도입니다. 출입구 좌표는 실제 진입부를 확인한 경우에만 적으세요. 확인된 출입구가 있으면 그 지점까지 경로를 검사합니다.</p><form className="operations-form" onSubmit={e=>{e.preventDefault();void action(async(request)=>{await request('/facilities',{shelterId:facilityId,operation,access,remainingPlaces:remaining===''?null:Number(remaining),source,checkedAt:new Date(checkedAt).toISOString(),expiresAt:new Date(until).toISOString(),...((entranceLat||entranceLng)?{entrance:{lat:entranceLat===''?null:Number(entranceLat),lng:entranceLng===''?null:Number(entranceLng)}}:{})});});}}>
      <label>등록 시설 ID<input required value={facilityId} onChange={e=>setFacilityId(e.target.value)}/></label><label>확인 시점 개방<select value={operation} onChange={e=>{setOperation(e.target.value);if(e.target.value==='closed')setRemaining('');}}><option value="unknown">미확인</option><option value="open">개방 확인</option><option value="closed">폐쇄 확인</option></select></label>
      <label>확인 시점 남은 자리(모르면 비워두기)<input type="number" min="0" max="100000" disabled={operation==='closed'} value={remaining} onChange={e=>setRemaining(e.target.value)}/></label><label>진입부 접근<select value={access} onChange={e=>setAccess(e.target.value)}><option value="unknown">미확인</option><option value="accessible">확인 시점 접근 가능</option><option value="blocked">차단 확인</option></select></label>
      <label>확인시각<input type="datetime-local" required value={checkedAt} onChange={e=>setCheckedAt(e.target.value)}/></label><label>유효기한(최대 24시간)<input type="datetime-local" required value={until} onChange={e=>setUntil(e.target.value)}/></label>
      <label>출입구 위도(선택)<input type="number" step="any" value={entranceLat} onChange={e=>setEntranceLat(e.target.value)}/></label><label>출입구 경도(선택)<input type="number" step="any" value={entranceLng} onChange={e=>setEntranceLng(e.target.value)}/></label>
      <label>확인 근거·문서번호(개인정보 제외)<textarea required minLength={5} maxLength={250} value={source} onChange={e=>setSource(e.target.value)}/></label><button disabled={busy} className="primary-button">시설 확인 저장</button></form>
      <details><summary>현재 저장된 시설 확인 {data.facilities.length}건</summary>{data.facilities.map(f=><p key={f.shelterId}>{f.shelterId} · {f.operation} · {f.source} · 기한 {new Date(f.expiresAt).toLocaleString('ko-KR')}</p>)}</details></section>
    <section className="workspace-card operations-form"><h2>공식 침수·통제 도형 반영</h2><p>검토한 운영용 JSON만 수용합니다. SHP·GeoJSON·CSV 원본은 먼저 자료 수용 파이프라인에서 정규화하고, 당시 수신 가능 시각과 현재 유효기간을 확인해야 합니다. 과거 재생·합성 자료를 현재 경로에 올리지 마세요.</p><label>운영용 도형 JSON(100KB 이하)<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(!file)return;void action(async(request)=>{if(file.size>100000)throw new Error('파일이 너무 큽니다.');let value:any;try{value=JSON.parse(await file.text());}catch{throw new Error('JSON 파일 형식을 확인하세요.');}if(value.synthetic!==false||value.historical===true)throw new Error('현재 유효 실자료만 허용합니다.');await request('/controls',value);});e.currentTarget.value='';}}/></label>{data.controls.map(c=><div className="operations-record" key={c.id}><strong>{c.zone.name}</strong><p>유효기한 {new Date(c.validUntil).toLocaleString('ko-KR')}</p><button disabled={busy} className="secondary-button" onClick={()=>void action(async(request)=>{await request('/controls/'+encodeURIComponent(c.id)+'/withdraw',{});})}>현재 경로 반영 철회</button></div>)}</section></>}</>}
    <footer>첨부는 비공개 운영자 검토용 · 공식 통제와 현장 안내 우선</footer></div></>;
}
function ReportReview({report,busy,review,token}:{report:CitizenReport;token:string;busy:boolean;review:(body:unknown)=>Promise<void>}) {
  const [summary,setSummary]=useState(report.summary??''),[source,setSource]=useState(''),[draftNote,setDraftNote]=useState(''),[drafting,setDrafting]=useState(false);
  // 11-11 공개 요약 AI 초안(서버). 초안만 채우고, 공개는 운영자가 '검토 후 반영'을 눌러야 된다.
  const makeDraft=async()=>{setDrafting(true);setDraftNote('초안을 만드는 중…');
    try{const r=await fetch(`/api/operator/reports/${encodeURIComponent(report.id)}/summary-draft`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-RainPath-Action':'1'},body:'{}',cache:'no-store',signal:AbortSignal.timeout(30000)});
      const v=await r.json().catch(()=>({}));if(!r.ok||typeof v.draft!=='string')throw new Error(v.message||'초안을 만들지 못했습니다.');setSummary(v.draft);setDraftNote(v.note||'초안 · 확인 후 고쳐 쓰세요');}
    catch(e){setDraftNote(e instanceof Error?e.message:'초안을 만들지 못했습니다.');}finally{setDrafting(false);}};
  const addBasis=(text:string)=>setSource(s=>s.includes(text)?s:(s.trim()?`${s.trim()} · ${text}`:text).slice(0,250));
  const status=reportStatus(report),expired=status==='expired',canApprove=!expired&&['pending','approved'].includes(report.state);
  const meta=REPORT_STATUS[status]??{label:status,tone:'muted'},done=!['pending','approved'].includes(report.state)||expired;
  const mapUrl=`https://map.kakao.com/link/map/${encodeURIComponent('시민 제보 · '+report.type)},${report.lat},${report.lng}`;
  const head=<header className="report-head"><span className={`report-type report-type-${report.type}`}>{report.type}</span><span className={`report-status tone-${meta.tone}`}>{meta.label}</span><span className="report-ago">{ago(report.observedAt)} 확인</span>{!done&&<span className="report-expiry">{remain(report.expiresAt)}</span>}</header>;
  const body=<><p className="report-text">{report.description}</p>{!!report.attachments?.length&&<OperatorReportMedia reportId={report.id} attachments={report.attachments} token={token} defaultOpen={!done}/>}
    <div className="report-where"><span>제보 지점 {report.lat.toFixed(5)}, {report.lng.toFixed(5)}</span><a href={mapUrl} target="_blank" rel="noreferrer noopener">지도에서 보기 ↗</a><small>{new Date(report.observedAt).toLocaleString('ko-KR')} 확인 · {report.id.slice(0,8)}</small></div></>;
  if(done)return <article className={`operations-record report-card report-done tone-${meta.tone}`}>{head}{body}<p className="report-result">{report.reviewSource?`검토 근거: ${report.reviewSource}`:'검토 기록 없음'}{report.reviewedAt?` · ${new Date(report.reviewedAt).toLocaleString('ko-KR')}`:''}</p></article>;
  return <article className={`operations-record operations-form report-card tone-${meta.tone}`}>{head}{body}{report.state==='approved'&&report.summary&&<p className="report-result">현재 공개 요약: {report.summary}</p>}<div className="report-field-head"><span>공개 요약(원문과 별도·개인정보 금지)</span><button type="button" className="secondary-button draft-button" disabled={busy||drafting||!canApprove} onClick={()=>void makeDraft()}>{drafting?'만드는 중…':'✨ AI 초안 만들기'}</button></div>
    <input aria-label="공개 요약" maxLength={100} value={summary} onChange={e=>{setSummary(e.target.value);}}/>{draftNote&&<small className="draft-note">{draftNote}</small>}
    <div className="report-field-head"><span>검토 근거(운영자가 직접 확인한 것 · 5자 이상·연락처 금지)</span></div>
    <div className="basis-chips">{['CCTV로 확인','현장 확인','첨부 사진으로 확인','같은 위치 제보 여러 건','기관 통보 확인'].map(t=><button type="button" key={t} className="basis-chip" onClick={()=>addBasis(t)}>+ {t}</button>)}</div>
    <input aria-label="검토 근거" minLength={5} maxLength={250} value={source} onChange={e=>setSource(e.target.value)}/><div className="operations-buttons"><button disabled={busy||!canApprove||summary.trim().length<2||source.trim().length<5} className="primary-button" onClick={()=>void review({state:'approved',summary,source})}>검토 후 반영</button><button disabled={busy||expired||source.trim().length<5} className="secondary-button" onClick={()=>void review({state:report.state==='approved'?'withdrawn':'rejected',source})}>{report.state==='approved'?'반영 철회':'반려'}</button></div><small>시민 제보 검토는 기관의 침수 확정이나 공식 통제 발령이 아닙니다.</small></article>;
}
// 11-11 검토 화면 가독성: 상태를 한글·색으로, 대기 제보를 위에, 처리된 제보는 접어서.
const REPORT_STATUS:Record<string,{label:string;tone:string}>={pending:{label:'검토 대기',tone:'alert'},approved:{label:'지도 반영 중',tone:'ok'},rejected:{label:'반려',tone:'muted'},withdrawn:{label:'반영 철회',tone:'muted'},expired:{label:'만료',tone:'muted'}};
function ago(iso:string){const m=Math.max(0,Math.round((Date.now()-Date.parse(iso))/60000));return m<1?'방금':m<60?`${m}분 전`:m<1440?`${Math.floor(m/60)}시간 ${m%60}분 전`:`${Math.floor(m/1440)}일 전`;}
function remain(iso:string){const m=Math.round((Date.parse(iso)-Date.now())/60000);return m<=0?'만료됨':m<60?`${m}분 뒤 만료`:`${Math.floor(m/60)}시간 ${m%60}분 뒤 만료`;}
function ReportLists({reports,render}:{reports:CitizenReport[];render:(report:CitizenReport)=>React.ReactNode}){
  const newest=[...reports].sort((a,b)=>Date.parse(b.receivedAt)-Date.parse(a.receivedAt));
  const active=[...newest.filter(r=>reportStatus(r)==='pending'),...newest.filter(r=>reportStatus(r)==='approved')],done=newest.filter(r=>!active.includes(r));
  const pending=active.filter(r=>r.state==='pending').length;
  return <>{!!reports.length&&<p className="report-counts"><strong className={pending?'tone-alert':''}>검토 대기 {pending}건</strong><span>지도 반영 중 {active.length-pending}건</span><span>처리 완료 {done.length}건</span></p>}
    {active.map(render)}{!active.length&&!!reports.length&&<p className="empty-state">지금 검토할 제보가 없습니다.</p>}
    {!!done.length&&<details className="report-done-list"><summary>처리된 제보 {done.length}건 보기</summary>{done.map(render)}</details>}</>;
}
