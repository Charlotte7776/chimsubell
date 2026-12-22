import React from 'react';
import { useAppContext } from '../AppContext';
import { BookOpen, MapPin, SlidersHorizontal, Route, MessageSquareWarning, ShieldQuestion, History } from 'lucide-react';
import { PAST_EVENTS } from '../domain/pastEvents';
import { RouteCheckSummary } from '../components/RouteCheckSummary';
import { RiskEvidence } from '../components/RiskEvidence';
import { DisplaySettings } from '../components/DisplaySettings';
import { Emergency119 } from '../components/Emergency119';
import { useDisplayPreferences } from '../DisplayPreferences';
import { ServiceGuide,LocationPrivacyGuide } from '../components/ServiceGuide';
import { DangerAlarmSettings } from '../components/DangerAlarm';
export function More(){
 const {navigate,demoState,setDemoState}=useAppContext();
 const {a11y}=useDisplayPreferences();
 return <div className="mobile-screen more-screen more-compact"><section className="mobile-heading" aria-label="화면 제목"><h1>더보기</h1></section><main>
  {/* 11-24 사용자 요청: 긴급 신고를 맨 위(화면 설정 위로), 위험 상황 제보를 바로 아래로. */}
  <section className="more-emergency" aria-labelledby="more-emergency-title"><h2 id="more-emergency-title">긴급 신고</h2><Emergency119 smsFirst={a11y.on&&a11y.hearing}/></section>
  <button className="more-report-entry" onClick={()=>navigate('report')}><MessageSquareWarning size={25}/>위험 상황 제보<span>›</span></button>
  {/* 11-21: 장애인 모드를 화면 설정 안 어르신 모드 옆으로 합치고(국제 장애인 기호), 펼쳐 둔다. */}
  <details className="fold-card display-fold" open><summary><SlidersHorizontal size={24}/><span>화면 설정<small>어르신 모드 · 장애인 모드 · 글자 크기</small></span></summary><div className="fold-body"><DisplaySettings onHome={()=>navigate('home')}/></div></details>
  <DangerAlarmSettings/>
  {/* 11-24 사용자 요청: 관제 웹 '데이터 모드 → 과거 사건'처럼, 앱에서도 과거 사건 당시 자료로 화면을 재현한다. */}
  <details className="fold-card past-event-fold" open={demoState.startsWith('과거 사건')||undefined}><summary><History size={24}/><span>과거 사건 시연<small>오송 2023 · 거제 2026 당시 기록으로 앱 화면 재현</small></span></summary><div className="fold-body past-event-body">
   {PAST_EVENTS.map(e=><button key={e.id} type="button" className="past-event-option" aria-pressed={demoState===e.id} onClick={()=>{setDemoState(e.id);navigate('home');}}><strong>{e.title}</strong><span>{e.when}</span><small>{e.summary}</small></button>)}
   {demoState!=='평상시'&&<button type="button" className="past-event-exit" onClick={()=>{setDemoState('평상시');navigate('home');}}>실데이터로 돌아가기</button>}
   <p className="past-event-note">보존된 공개 기록만 씁니다. 강수는 당시 기록이 없어 '기록 없음'으로 보여요. 대피소는 등록 명단이며 당시 개방 여부는 확인되지 않았습니다. 침수벨이 당시 운영됐다는 뜻이 아닙니다.</p>
  </div></details>
  <details className="fold-card" id="situation-evidence"><summary><ShieldQuestion size={24}/><span>상황 판단 근거<small>관측값과 판단 범위</small></span></summary><div className="fold-body"><RiskEvidence compact/></div></details>
  <details className="fold-card" id="route-guide"><summary><Route size={24}/><span>경로검사 안내<small>짧은 설명 · 마지막 검사 요약</small></span></summary><div className="fold-body"><RouteCheckSummary/></div></details>
  <details className="fold-card"><summary><MapPin size={24}/><span>위치·개인정보 안내<small>좌표 전달과 제보 보관</small></span></summary><div className="fold-body"><LocationPrivacyGuide/></div></details>
  <details className="fold-card" id="service-guide"><summary><BookOpen size={24}/><span>이용 가이드<small>사용 방법 · 제공 범위</small></span></summary><div className="fold-body"><ServiceGuide/></div></details>
 </main></div>;
}
