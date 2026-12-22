import React from 'react';
import { MessageSquareWarning } from 'lucide-react';
import { OFFICIAL_ALERT_NOTICE } from '../domain/riskCommunication';
import { OfficialAlertItems, useOfficialAlertFeed } from './OfficialAlertFeed';

/* 11-01: 실제 수신 상태를 보여준다. AppProvider 밖·조회 전에는 기존 '미연계' 고정 문구 그대로. */
export function OfficialAlertNotice({compact=false,senior=false}:{compact?:boolean;senior?:boolean}) {
  const view=useOfficialAlertFeed();
  const live=view.phase!=='unlinked';
  if(compact)return <details className={`official-alert-compact phase-${view.phase}${senior?' official-alert-senior':''}`} data-alert-state={view.state}><summary><MessageSquareWarning size={senior?22:18}/>{live?view.title:`${OFFICIAL_ALERT_NOTICE.title} · 현장 안내 우선`}</summary>{live&&<OfficialAlertItems view={view} limit={senior?2:3}/>}<p>{view.detail}</p><p>{view.priority}</p></details>;
  return <section className={`official-alert-notice phase-${view.phase}`} aria-label="공식 재난문자 연계 상태" data-alert-state={view.state}>
    <MessageSquareWarning size={20} aria-hidden="true"/>
    <div><strong>{view.title}</strong>{live&&<OfficialAlertItems view={view} limit={3}/>}<p>{view.detail}</p><p className="official-alert-priority">{view.priority}</p></div>
  </section>;
}
