// 11-11 다른 지역 실시간 시연 바로가기: 한 줄 칩 + 시연 순서 표시. 칩을 누르면 그 지역을 실시간으로 조회해 지역 상황판을 연다.
// 주소창에 ?demo=osong 처럼 붙이면 발표 때 바로 그 지역으로 시작한다.
// 11-24 사용자 요청: '실시간 지역'은 지금 호우특보·침수 주의 이상인 곳만(liveAlertRegions).
// 11-24 개선안 1: 화면 위에는 호우특보·주의 이상 지역 칩만(LiveAlertBar), 시연 지역·시연 순서는 맨 아래 '발표 도구'로 접는다(DemoToolsBar).
import React from 'react';
import {CloudRain,History,MapPinned,Presentation} from 'lucide-react';
import {LIVE_DEMO_REGIONS,LIVE_DEMO_STEPS,type LiveDemoRegion} from './liveDemoRegions';
import type {LiveAlertRegion} from './liveAlertRegions';

const near=(a:{lat:number;lng:number},b:{lat:number;lng:number})=>Math.abs(a.lat-b.lat)<.0005&&Math.abs(a.lng-b.lng)<.0005;
export type AlertsReady='ready'|'loading'|'failed';

/** 지금 호우특보·침수 주의 이상인 지역. 없을 때는 전국 화면에서만 한 줄로 알리고, 지역 화면에서는 자리를 차지하지 않는다. */
// 11-30 Codex UI 상의: 실제 사례 재현 화면에서 '실시간 지역'은 지금 상황처럼 읽힌다 → title='사례 지역'.
export function LiveAlertBar({point,busy,alerts,alertsReady,onPickAlert,showEmpty,title='실시간 지역',criteria}:{point:{lat:number;lng:number};busy:boolean;alerts:LiveAlertRegion[];alertsReady:AlertsReady;onPickAlert:(r:LiveAlertRegion)=>void;showEmpty:boolean;title?:string;criteria?:string}){
 const activeAlert=alerts.find(r=>near(r,point));
 if(!alerts.length&&!showEmpty)return null;
 return <section className="live-demo-bar live-alert-bar" aria-label={title}>
  <div className="live-demo-regions"><span className="live-demo-title"><MapPinned size={15}/>{title}</span>
   {alerts.map(r=><button key={r.code} type="button" className="live-alert-chip" aria-pressed={activeAlert?.code===r.code} disabled={busy&&activeAlert?.code!==r.code} title={`${r.sub} · ${r.reason}`} onClick={()=>onPickAlert(r)}><CloudRain size={14} aria-hidden="true"/>{r.label}<small>{r.reason}</small></button>)}
   {!alerts.length&&<span className="live-alert-empty" role="status">{alertsReady==='ready'?'지금 호우특보·침수 주의 이상 지역 없음':alertsReady==='failed'?'특보·강수 자료를 받지 못해 확인할 수 없음(없다는 뜻 아님)':'특보·강수 확인 중'}</span>}
  </div>
  {criteria?<p className="live-demo-note">{criteria}</p>:activeAlert?<p className="live-demo-note">{activeAlert.sub} · {activeAlert.reason} · 행정구역 대표 지점 기준 실시간 조회</p>
   :<p className="live-demo-note">기준: 기상청 호우주의보·경보, 60분 강수 30mm 이상, 조회 지역 보조지수 '주의' 이상</p>}
 </section>;
}

/** 발표 도구: 시연 지역 6곳 + 시연 순서. 평소에는 접혀 있고 ?demo= 로 시작하면 펼친다. */
export function DemoToolsBar({point,step,busy,onPick}:{point:{lat:number;lng:number};step:number;busy:boolean;onPick:(r:LiveDemoRegion)=>void}){
 const active=LIVE_DEMO_REGIONS.find(r=>near(r,point));
 const startOpen=Boolean(new URLSearchParams(window.location.search).get('demo'));
 return <details className="desk-card demo-tools" open={startOpen||undefined}>
  <summary><Presentation size={16}/>발표 도구 <small>시연 지역 {LIVE_DEMO_REGIONS.length}곳 · 시연 순서</small></summary>
  <div className="live-demo-regions">{LIVE_DEMO_REGIONS.map(r=><button key={r.id} type="button" aria-pressed={active?.id===r.id} disabled={busy&&active?.id!==r.id} title={`${r.sub} · ${r.lesson}`} onClick={()=>onPick(r)}>{r.label}</button>)}
   {active?.replayEvent&&<a className="live-demo-replay" href={`/incident-replay?event=${active.replayEvent}`} target="_blank" rel="noreferrer"><History size={14}/>이 지역 과거 사건</a>}</div>
  <ol className="live-demo-steps" aria-label="시연 순서">{LIVE_DEMO_STEPS.map((s,i)=><li key={s} data-on={i===step} data-done={i<step}>{i+1}. {s}</li>)}</ol>
  {active&&<p className="live-demo-note">{active.sub} · 행정구역 대표 지점 기준 실시간 조회 · {active.lesson}</p>}
 </details>;
}
