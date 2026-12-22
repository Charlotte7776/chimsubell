import {ReportAttachments} from './ReportAttachments';
import {Emergency119} from './Emergency119';
import type {ReportMediaUpload} from '../domain/reportMedia';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, MapPin, Send } from 'lucide-react';
import { useAppContext } from '../AppContext';
import type { ReportReceipt, ReportRequestRef } from '../domain/operations';
import { createReportRequest, forgetReceiptRef, lookupReceipt, readReceiptRef, receiptLabels, ReceiptApiError, saveReceiptRef, sendReport, type ReportInput } from '../domain/reportClient';

export const localInputTime = (at = Date.now()) => {
  const date = new Date(at); return new Date(at-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
export function CitizenReport() {
  const { mockData, navigate, demoState, trainingStep, community, communityError } = useAppContext();
  const location = mockData.userLocation, synthetic = trainingStep !== null || demoState !== '평상시';
  const [type,setType] = useState('침수'), [description,setDescription] = useState(''), [observedAt,setObservedAt] = useState(localInputTime), [consent,setConsent] = useState(false);
  const [attachments,setAttachments]=useState<ReportMediaUpload[]>([]),[reading,setReading]=useState(false);
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [receipt,setReceipt] = useState<ReportReceipt|null>(null);
  const [saved,setSaved] = useState(false), [uncertain,setUncertain] = useState(false), [checkedAt,setCheckedAt] = useState('');
  const requestRef = useRef<ReportRequestRef|null>(null), pendingBody = useRef<ReportInput|null>(null), locked = useRef(false);
  const showReceipt = (value:ReportReceipt) => { setReceipt(value);setUncertain(false);setCheckedAt(new Date().toLocaleString('ko-KR'));setDescription('');setConsent(false);setAttachments([]);setReading(false); };
  const check = async() => {
    if (locked.current || synthetic || !requestRef.current) return;
    locked.current=true;setBusy(true);setError('');
    try { showReceipt(await lookupReceipt(requestRef.current)); }
    catch(error) {
      setUncertain(true);
      setError(error instanceof ReceiptApiError && error.code==='receipt_not_found'
        ? '접수 기록을 찾지 못했습니다. 자동으로 다시 제출하지 않습니다. 같은 내용 재전송에는 기존 요청 식별값을 유지합니다.'
        : '지금은 접수 상태를 확인할 수 없습니다. 이전 표시를 현재 상태로 보지 마세요. 잠시 후 다시 조회해 주세요.');
    } finally { locked.current=false;setBusy(false); }
  };
  useEffect(()=>{
    if(synthetic)return;
    try {
      requestRef.current=readReceiptRef(window.localStorage);
      if(requestRef.current){setSaved(true);setUncertain(true);void check();}
    } catch {setError('이 기기의 접수 확인 저장소에 접근할 수 없습니다. 저장 설정을 확인해 주세요.');}
  },[synthetic]);
  const submit = async(event:React.FormEvent) => {
    event.preventDefault(); if (synthetic || reading || locked.current || receipt || !community?.reviewEnabled || communityError) return;
    locked.current=true;setBusy(true);setError('');
    try {
      const ref=requestRef.current??createReportRequest();
      // Persist before sending: losing an HTTP response must not lose identity.
      saveReceiptRef(window.localStorage,ref);requestRef.current=ref;setSaved(true);
      const body=pendingBody.current??{type,description,observedAt:new Date(observedAt).toISOString(),lat:location.lat,lng:location.lng,consent,...(attachments.length?{attachments}:{})};
      pendingBody.current=body;
      if(uncertain){
        try { showReceipt(await lookupReceipt(ref));return; }
        catch(error){if(!(error instanceof ReceiptApiError)||error.code!=='receipt_not_found')throw error;}
      }
      showReceipt(await sendReport(body,ref));pendingBody.current=null;
    } catch(error) {
      const definite=error instanceof ReceiptApiError&&error.status===400;
      if(definite)pendingBody.current=null;
      setUncertain(!definite);
      setError(error instanceof Error?error.message:'접수 여부가 미확인입니다. 중복 전송하지 말고 상태를 먼저 조회해 주세요.');
    } finally {locked.current=false;setBusy(false);}
  };
  const newReport = () => {
    if(locked.current)return;
    // Ambiguous requests retain their identity, including after reload/edits.
    try {forgetReceiptRef(window.localStorage);}catch{setError('접수 확인 기록을 지울 수 없습니다.');return;}
    requestRef.current=null;pendingBody.current=null;setSaved(false);setReceipt(null);setUncertain(false);setError('');setObservedAt(localInputTime());setAttachments([]);setReading(false);
  };
  return <div className="mobile-screen report-screen"><section className="mobile-heading" aria-label="화면 제목"><button className="secondary-button" onClick={()=>navigate('home')}><ArrowLeft size={18}/>돌아가기</button><h1>위험 상황 제보</h1></section>
    <main className="operations-content">
    {/* 11-30 Codex 점검: 제보 양식만 보이고 긴급 구조 안내는 맨 아래 접힌 곳에 있었다 → 양식 위에 119. */}
    <section className="report-119-lead" aria-label="긴급 구조 안내"><strong>사람이 위험하면 제보보다 119가 먼저예요.</strong><Emergency119/></section>
    <>
    {saved&&<section className="workspace-card receipt-card" aria-label="이 기기의 최근 접수 상태" aria-live="polite">
      <h2>{uncertain?'현재 접수 상태 미확인':receipt?receiptLabels[receipt.state]:'접수 여부 미확인'}</h2>
      {receipt&&uncertain&&<p>이전 조회 상태: {receiptLabels[receipt.state]}</p>}
      {receipt&&<><p>접수번호 <code>{receipt.id}</code></p><p>서버 접수 {new Date(receipt.receivedAt).toLocaleString('ko-KR')}</p><p>유효기한 {new Date(receipt.expiresAt).toLocaleString('ko-KR')}</p><p>마지막 조회 {checkedAt}</p></>}
      <p>{uncertain?'통신 확인 전입니다. 이전 조회 결과가 있다면 현재 상태가 아닐 수 있습니다.':'운영자 승인은 공식 침수 확정·현장 안전 확인이 아닙니다. 검토 대기 자료는 지도·경로에 반영하지 않습니다.'}</p>
      <div className="operations-buttons"><button className="secondary-button" disabled={busy} onClick={()=>void check()}>{busy?'확인 중…':'접수 상태 다시 조회'}</button>
        {receipt&&<button className="secondary-button" disabled={busy} onClick={newReport}>기기 기록 지우고 새 상황 제보</button>}</div>
      <small>이 기기에는 최근 요청의 조회용 정보만 최대 7일 보관합니다. 위치·제보 원문은 저장하지 않습니다. 기기 기록을 지워도 서버 제보가 취소되지는 않습니다.</small>
    </section>}
    {error&&<p role="alert" className="inline-warning">{error}</p>}
    {!receipt&&<form className="operations-form workspace-card" onSubmit={submit}>
      <div className="report-location report-location-compact"><MapPin size={22}/><span><small>제보할 위치 · GPS와 다를 수 있어요</small><strong>{location.address}</strong></span><button type="button" className="secondary-button" onClick={()=>navigate('home')}>변경</button></div>
      {pendingBody.current&&uncertain&&<p role="status">재전송은 처음 입력한 내용으로만 진행합니다. 먼저 접수 여부를 조회해 주세요.</p>}
      <label>상황 종류<select disabled={busy||!!pendingBody.current} value={type} onChange={e=>setType(e.target.value)}><option>침수</option><option>통제</option><option>지하차도</option></select></label>
      <label>직접 확인한 시각<input type="datetime-local" required disabled={busy||!!pendingBody.current} value={observedAt} onChange={e=>setObservedAt(e.target.value)}/></label>
      <label>상황 설명<textarea required minLength={5} maxLength={500} rows={3} disabled={busy||!!pendingBody.current} value={description} onChange={e=>setDescription(e.target.value)} placeholder="예: 도로 가장자리까지 물이 차올랐습니다. 통행 상황은 확인하지 못했습니다."/></label>
      <small className="muted-copy">이름·연락처·개인 주소는 적지 마세요.</small>
      <ReportAttachments disabled={busy||!!pendingBody.current} onChange={setAttachments} onBusy={setReading}/>
      <label className="consent-line"><input type="checkbox" required disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>위치·내용·첨부의 검토용 저장과, 검토된 위치·요약 공개에 동의해요.</span></label>
      <details className="report-details"><summary>제보 이용·보관 안내</summary><p>선택 위치·확인시각·내용을 서버에 저장하고, 승인된 위치·검토 요약을 공개 지도와 경로 검사에 사용하는 데 동의합니다. 원문·사진·영상은 운영자만 검토하며 공개 지도에 노출하지 않습니다. 운영자가 공개 요약을 쓸 때 제보 글(사진·위치 제외)을 AI 요약 도구에 보낼 수 있으며, 요약은 운영자가 확인한 뒤에만 공개됩니다. 첨부 원본에는 촬영 위치 등 메타정보가 포함될 수 있습니다. 7일 경과 자료는 조회에서 제외하고 서버 운영 중 매시간·재시작 시 정리합니다. 이 기기에 최근 요청의 비공개 조회용 정보만 보관합니다.</p></details>
      {synthetic?<p role="status" className="report-send-status">시연 입력 · 실제 제보는 보내지 않아요.</p>:(!community?.reviewEnabled||communityError)&&<p role="status" className="report-send-status">접수 연결 미확인 · 아직 전송되지 않았어요.</p>}
      <button className="primary-button" disabled={synthetic||busy||reading||!consent||!community?.reviewEnabled||!!communityError}><Send size={18}/>{busy?'확인 중…':uncertain?'접수 확인 후 같은 요청 재시도':'검토 요청 보내기'}</button>
    </form>}
    </>
    <details className="workspace-card report-details"><summary>제보 처리 과정</summary><p>접수 → 운영자 검토 → 승인된 위험 지점 공개 → 경로 후보와 대조 → 유효기한 종료 또는 철회</p><p>시민 제보는 공식 통제·침수확정 자료와 구분합니다. 기본 유효기간은 확인시각부터 2시간이며, 새 근거 없이 연장하지 않습니다.</p><p>긴급 구조는 119를 이용하세요. 시민 제보는 공식 신고를 대신하지 않습니다.</p></details></main></div>;
}
