import {History as ReplayHistory} from 'lucide-react';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Activity,ArrowLeft,ArrowUpRight,BookOpen,Building2,ChevronRight,ClipboardCheck,CloudRain,Database,FlaskConical,LayoutDashboard,Layers,MessageSquareWarning,PanelLeftClose,ShieldCheck,Smartphone,TriangleAlert,Waves,X} from 'lucide-react';
import {LiveAlertBar} from './LiveDemoBar';
import type {LiveAlertRegion} from './liveAlertRegions';
import {provinceShortName} from '../domain/nationalOverview';
import {IncidentBoard,demoIncidentSeeds} from './IncidentBoard';
import {demoReviews} from './reportFixtures';
import {RegionDetailRow} from './RegionDetailRow';
import {NowTodoPanel,type TodoItem} from './NowTodoPanel';
import {BrandLogo} from '../components/BrandLogo';
import {safeLocalStorage} from '../polyfills';
import {NationalOverview} from '../components/NationalOverview';
import {CONTROL_REGIONS,CONTROL_SCENARIOS,controlObservations,controlSnapshot,kstCaseTime,realCaseAlerts,realCaseMoment,realCaseRain,realCaseRiver,REAL_CASE_NAME,type ControlRegionId} from './controlFixtures';
import {ControlMap} from './ControlMap';
import {ControlEvidence,ControlMore,ControlReviews,ControlSources} from './ControlPanels';
import {ArchiveFacilities} from './ArchiveFacilities';
import type {DemoState} from '../types';
import {ClusterPanel,type ClusterDecision} from './ClusterPanel';
import {clusterSignals,type SignalCluster} from '../domain/signalClusters';
import {geojeDemoSignals,GEOJE_DEMO_NOTE} from './geojeClusterDemo';
import type {ClusterSummary} from '../server/clusterSummary';
import {SituationBriefCard} from './SituationBriefCard';
import {opinionTodo,type OpinionStatus} from '../domain/riskOpinion';
import {focusOpinionCard} from './RiskOpinionCard';
import {CctvPatrolPanel} from './CctvPatrolPanel';
import {RiskShape} from './RiskShape';
import {situationFacts} from '../domain/situationBrief';
import {confirmedZoneFrom,saveConfirmedZone} from '../domain/confirmedZones';
import {ShelterCctv} from './ShelterCctv';
import {ShelterContextView} from './ShelterContextCard';
import {geojeShelterContexts,GEOJE_CONTEXT_DEMO_NOTE} from './geojeShelterContextDemo';
import './control.css';
import {ControlTopbar,goMode} from './ControlTopbar';
// 11-24 사용자 요청: 실데이터 관제와 같은 메뉴 순서·아이콘.
const nav=[{id:'overview',label:'상황 개요',icon:LayoutDashboard},{id:'analysis',label:'위험 분석',icon:Activity},{id:'shelters',label:'대피시설',icon:ShieldCheck},{id:'sources',label:'데이터 현황',icon:Database},{id:'incidents',label:'사건 대응',icon:ClipboardCheck},{id:'more',label:'더보기',icon:BookOpen},{id:'reviews',label:'시민 제보',icon:ShieldCheck}] as const;
type View=typeof nav[number]['id'];
const TITLES:Record<View,string>={overview:'지역 재난 상황',analysis:'위험 판단 근거',shelters:'가까운 대피시설',sources:'기관별 데이터 현황',incidents:'사건 대응 보드',more:'더보기',reviews:'시민 제보 검토'};
export function ControlDemo({scenario,onScenario}:{scenario:DemoState;onScenario:(s:DemoState)=>void}){
 const params=new URLSearchParams(window.location.search);
 const [view,setView]=useState<View>(()=>nav.some(i=>i.id===params.get('view'))?params.get('view') as View:'overview');
 const [region,setRegion]=useState<ControlRegionId>(()=>CONTROL_REGIONS.some(r=>r.id===params.get('demoRegion'))?params.get('demoRegion') as ControlRegionId:'geoje');
 const [regional,setRegional]=useState(()=>params.get('scope')==='region'),[province,setProvince]=useState(''),[drawer,setDrawer]=useState(false),[queryMessage,setQueryMessage]=useState('');
 const menuRef=useRef<HTMLButtonElement>(null),drawerRef=useRef<HTMLElement>(null);
 const snapshots=useMemo(()=>CONTROL_REGIONS.map(r=>({spec:r,data:controlSnapshot(scenario,r.id)})),[scenario]);
 const selected=snapshots.find(s=>s.spec.id===region)??snapshots[0],data=selected.data,risk=data.aiAnalysis;
 // 11-29 실제 사례 재현(2026년 8월 거제). 시민 제보·CCTV·대피소 운영 상태만 시연으로 남는다.
 const moment=realCaseMoment(scenario)!,caseTime=kstCaseTime(moment.at);
 const caseRain=realCaseRain(scenario)!,caseEvidence={...caseRain,river:realCaseRiver(scenario)};
 const rows=useMemo(()=>controlObservations(scenario),[scenario]);
 const national=view==='overview'&&!regional;
 const visibleNav=nav.filter(n=>n.id!=='analysis'||regional||view==='analysis');
 const pins=useMemo(()=>[{id:'query',name:'조회 지점 · 거제 고현동',...data.userLocation,kind:'query' as const},...data.riskZones.map(z=>({...z,kind:'danger' as const})),...data.shelters.map(s=>({...s,kind:'facility' as const}))],[data]);
 useEffect(()=>{const url=new URL(window.location.href);url.searchParams.set('scenario',scenario);url.searchParams.set('demoRegion',region);if(view==='overview')url.searchParams.delete('view');else url.searchParams.set('view',view);if(regional)url.searchParams.set('scope','region');else url.searchParams.delete('scope');window.history.replaceState(null,'',url);window.scrollTo(0,0);},[view,region,regional,scenario]);
 useEffect(()=>{if(!drawer)return;drawerRef.current?.querySelector('button')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setDrawer(false);menuRef.current?.focus();}if(e.key==='Tab'){const nodes=Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')??[]),first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[drawer]);
 const go=(v:View)=>{setView(v);if(v==='overview')setRegional(false);if(v==='analysis')setRegional(true);setDrawer(false);setQueryMessage('');};
 const choose=(id:ControlRegionId)=>{setRegion(id);setRegional(true);setView('analysis');setQueryMessage('');};
 const close=()=>{setDrawer(false);menuRef.current?.focus();};
 // 11-19 거제 시연 묶음 분석: 가상 제보 + 거제 재난문자 문장 → 규칙 묶기 → 서버 AI 한 줄 정리(없으면 규칙) → 담당자 등록/무시.
 const geoje=region==='geoje';
 const [clusterNow]=useState(()=>Date.now());
 const clusters=useMemo(()=>geoje?clusterSignals(geojeDemoSignals(clusterNow),clusterNow):[],[geoje,clusterNow]);
 const geojeContexts=useMemo(()=>geoje?geojeShelterContexts(clusterNow):[],[geoje,clusterNow]);
 const [clusterSummaries,setClusterSummaries]=useState<Record<string,ClusterSummary>>({}),[clusterBusy,setClusterBusy]=useState(false);
 const [patrolLine,setPatrolLine]=useState<string|null>(null); // 11-23 CCTV 자동 순찰 → AI 상황 요약
 const [decisions,setDecisions]=useState<Record<string,ClusterDecision>>({});
 const [aiStatus,setAiStatus]=useState<OpinionStatus|null>(null); // 12-07 AI 확인 필요 → "지금 할 일" 맨 위
 useEffect(()=>{if(!geoje)return;let live=true;setClusterBusy(true);fetch('/api/demo/geoje-clusters',{signal:AbortSignal.timeout(30000)}).then(r=>r.ok?r.json():null).then(v=>{if(live&&Array.isArray(v?.summaries))setClusterSummaries(Object.fromEntries(v.summaries.map((s:ClusterSummary)=>[s.id,s])));}).catch(()=>{}).finally(()=>live&&setClusterBusy(false));return()=>{live=false;};},[geoje]);
 const registerCluster=(c:SignalCluster,summary:string)=>{setDecisions(d=>({...d,[c.id]:'registered'}));saveConfirmedZone(safeLocalStorage(),confirmedZoneFrom(c,summary));};
 const clusterSeeds=clusters.filter(c=>decisions[c.id]==='registered').map(c=>({key:'cluster:'+c.id,source:'report' as const,severity:(c.alerts?'high':'medium') as 'high'|'medium',title:(clusterSummaries[c.id]?.summary??c.summary).split(' · ')[0]+' · 제보 묶음',regionName:'경상남도 거제시',evidence:(clusterSummaries[c.id]?.summary??c.summary)+' · 시연',observedAt:c.lastAt,synthetic:true}));
 const circles=useMemo(()=>clusters.filter(c=>decisions[c.id]!=='ignored').map((c,i)=>({id:c.id,lat:c.lat,lng:c.lng,radiusM:c.radiusM,label:decisions[c.id]==='registered'?`확인된 위험 구간 · ${c.reports+c.alerts}건`:`${i+1} 제보 몰린 곳 · ${c.reports+c.alerts}건`,confirmed:decisions[c.id]==='registered'})),[clusters,decisions]);
 // 11-29 강수·특보 자동 접수는 실제 사례 값(ASOS 거제·당시 특보)으로, 시민 제보만 시연으로 남긴다.
 const rainHourIso=new Date(Math.floor(Date.parse(moment.at)/3600_000)*3600_000).toISOString();
 const demoSeeds=[...clusterSeeds,...demoIncidentSeeds({...selected.spec,rain:data.weather.currentRainfall},scenario==='호우주의보',demoReviews(selected.spec.label)).map(s=>s.source==='rain'?{...s,observedAt:rainHourIso,caseTag:'실제 사례',evidence:`기상청 ASOS 거제(294) 정시 1시간 강수 ${data.weather.currentRainfall} mm · 관측 ${kstCaseTime(rainHourIso)} · ${REAL_CASE_NAME} · 지역 전체 침수 판정 아님`}:s.source==='warning'?{...s,observedAt:'2026-08-16T04:30:00+09:00',caseTag:'실제 사례',evidence:`기상청 거제 호우주의보 · 2026.08.16 04:30 발표 · ${REAL_CASE_NAME}`}:s)];const demoPending=demoReviews(selected.spec.label).filter(r=>r.state==='대기').length;
 const aiTodo=opinionTodo(aiStatus);
 const demoTodo:TodoItem[]=[
  ...(aiTodo?[{id:'ai-opinion',...aiTodo,onClick:focusOpinionCard}]:[]),
  // 11-30 Codex 점검: 작은 '시연값' 칩을 놓치면 실제 처리 건수로 읽혔다 → 이름에 출처.
  {id:'incidents',label:'열린 사건(시연)',value:`${demoSeeds.length}건`,detail:`확인 필요 ${demoSeeds.length} · 심각 ${demoSeeds.filter(s=>s.severity==='high').length} · 사례 기록+가상 제보`,tone:demoSeeds.length?'urgent':'ok',onClick:()=>go('incidents')},
  {id:'reports',label:'가상 시민 제보 검토 대기',value:`${demoPending}건`,detail:demoPending?'가상 제보 검토 필요':'대기 없음',tone:demoPending?'warn':'ok',onClick:()=>go('reviews')},
  {id:'rain',label:'이 지역 60분 강수',value:`${data.weather.currentRainfall} mm`,detail:`ASOS 거제 · 실제 사례 · 30 mm 이상 ${rows.filter(r=>(r.rain??0)>=30).length}곳`,tone:data.weather.currentRainfall>=30?'urgent':data.weather.currentRainfall>=10?'warn':'info',onClick:()=>{setRegional(false);setView('overview');}},
  {id:'feeds',label:'자료 수신 문제',value:'시연',detail:'가상 자료 · 실제 수신 아님',tone:'info',onClick:()=>go('sources')},
 ];
 // 11-24 사용자 요청: 가상 상황 화면을 실데이터 관제와 같은 틀로(제목 줄 버튼, 수신 한 줄, 실시간 지역 칩, 요약 띠, 위험 띠, 오른쪽 '지금 할 일').
 const demoAlerts:LiveAlertRegion[]=rows.filter(r=>r.scenarioAdvisory||(r.rain??0)>=30||['주의','경계','위험'].includes(r.level)).map(r=>({code:r.region.code,label:r.region.district||provinceShortName(r.region.province),sub:r.region.name,lat:r.region.lat,lng:r.region.lng,reason:r.scenarioAdvisory?'실제 사례 · 호우주의보':`실제 사례 · 침수 ${r.level}`,rank:(r.score??0)})).sort((a,b)=>b.rank-a.rank);
 const pickAlert=(a:LiveAlertRegion)=>{const found=CONTROL_REGIONS.find(s=>rows.some(r=>r.region.code===a.code&&s.province===r.region.province&&s.district===r.region.district));if(found){setRegion(found.id);setRegional(true);setView('overview');}};
 const headline=risk.level==='위험'?'침수 위험!':risk.level==='경계'?'침수 경계':risk.level;
 return <div className="workspace dashboard-v3 dashboard-national control-demo" data-national={national} data-drawer="closed" data-view={view}><a href="#control-content" className="desk-skip">본문 바로가기</a>
 {drawer&&<><button className="control-drawer-shade" tabIndex={-1} aria-label="메뉴 닫기" onClick={close}/><aside ref={drawerRef} className="desk-sidebar control-drawer" aria-label="관제 메뉴"><button className="desk-drawer-close" onClick={close}><PanelLeftClose/>메뉴 접기<X/></button><div className="desk-brand"><BrandLogo size={45}/><strong>침수벨<small>재난 대응 관제</small></strong></div><nav>{visibleNav.map(n=><button key={n.id} data-section={n.id} aria-current={view===n.id?'page':undefined} onClick={()=>go(n.id)}><n.icon size={20}/>{n.label}<ChevronRight size={16}/></button>)}</nav><a className="control-drawer-link" href="/?scenario=침수위험"><Smartphone/>시민 앱 열기<ArrowUpRight size={16}/></a></aside></>}
 <div className="desk-body"><ControlTopbar current={view} mode={scenario} showAnalysis={regional} nationalActive={national} badge={demoPending} onNav={id=>{if(id==='replay')return false;go(id as View);return true;}} onMode={m=>{if(m==='과거 사건')goMode(m);else onScenario(m);}}/>
 <div className="control-demo-strip"><FlaskConical size={16}/><strong>실제 사례 재현</strong><span>{REAL_CASE_NAME} · {caseTime} · {moment.stage} · 지금 상황 아님 · 시민 제보·CCTV·대피소 운영은 시연</span><button onClick={()=>onScenario('평상시')}>실데이터로 전환 <ArrowUpRight size={14}/></button></div>
 <main className="desk-main control-main" id="control-content">
 <div className="control-heading"><div><span className="control-eyebrow">{national?'NATIONAL RAINFALL':view==='overview'?'지역 상황판':'CONTROL CENTER'}</span><h1>{national?'전국 강수 상황':view==='overview'?selected.spec.label+' 재난 상황':TITLES[view]}</h1></div>
  {/* 11-30 Codex UI 상의: 사례 모드에서도 전국 화면에서 거제를 한 번 더 찾아 눌러야 했다 → 제목 줄에서 바로 지역 상황판. */}
  {national&&<button type="button" className="control-case-link" onClick={()=>{setRegion('geoje');setRegional(true);setView('overview');}}>거제 지역 상황판 열기 <ArrowUpRight size={16}/></button>}
  {!national&&view!=='incidents'&&<div className="control-region-bar"><button className="control-back-national" onClick={()=>{setRegional(false);setView('overview');}}><ArrowLeft size={18}/><span>전국 상황</span></button>
   <details className="control-region-change"><summary>지역 바꾸기</summary><div className="control-region-change-body"><label>시연 지역<select aria-label="시연 지역 선택" value={region} onChange={e=>setRegion(e.target.value as ControlRegionId)}>{CONTROL_REGIONS.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label><small>실제 사례 · {moment.stage}</small></div></details>
   <span className="control-region-time">사례 시각 {caseTime}</span></div>}
 </div>
 <div className="feed-watch-bar" role="status" aria-label="수신 감시"><details className="feed-watch-fold"><summary className="feed-watch-title"><Activity size={16}/><b className="ok">실제 사례 기록 · 지금 수신 아님</b><span className="feed-watch-more">자료 보기</span></summary><div className="feed-watch-chips">{[['기상청 ASOS 거제 강수','당시 기록'],['호우 특보','당시 기록'],['재난문자','당시 원문'],['홍수통제소 독봉교 수위','당시 기록'],['도로 통제','재난문자 장소'],['행정안전부 대피시설','등록 명단'],['시민 제보·CCTV','시연']].map(([l,s])=><span key={l} data-tone="wait"><i/>{l} <small>{s}</small></span>)}</div></details></div>
 <LiveAlertBar point={data.userLocation} busy={false} showEmpty={national} alerts={demoAlerts} alertsReady="ready" onPickAlert={pickAlert} title="사례 지역" criteria={`${REAL_CASE_NAME} · ${caseTime} 당시 기록 · 기준: 호우주의보·경보, 60분 강수 30mm 이상, 보조지수 '주의' 이상`}/>
 {national?<><NationalOverview rows={rows} synthetic caseInfo={{label:`${REAL_CASE_NAME} · ${caseTime} · ${moment.stage}`,warning:moment.warning,sms:realCaseAlerts(scenario).length}} province={province} onProvince={p=>{setProvince(p);setQueryMessage('');}} onOpen={r=>{const found=CONTROL_REGIONS.find(s=>s.province===r.region.province&&s.district===r.region.district);if(found)choose(found.id);}} onQuery={r=>{const found=CONTROL_REGIONS.find(s=>s.province===r.province&&s.district===r.district);if(found)choose(found.id);else setQueryMessage('이 지역은 시연 표본이 없습니다. '+CONTROL_REGIONS.map(s=>s.label).join(' · ')+' 중 선택하세요.');}}/>{queryMessage&&<p className="control-query-message" role="status">{queryMessage}</p>}</>:<>
 {(view==='analysis'||view==='overview')&&<div className="control-region-tabs" role="group" aria-label="선택 지역 확인"><button aria-pressed={view==='analysis'} onClick={()=>{setRegional(true);setView('analysis');}}>위험 판단 근거</button><button aria-pressed={view==='overview'} onClick={()=>{setRegional(true);setView('overview');}}>지역 상황판</button></div>}
 {view==='overview'&&<><div className="control-metrics"><section className="control-risk-hero" data-level={risk.level}><RiskShape level={risk.level}/><span>현재 위험 수준 <em className="control-rule-chip">규칙 기반 판단 · 실제 사례</em></span><strong>{headline}</strong>{/* 11-30 Codex UI 상의: 판단 보류인데 '보조지수 /100'(빈 숫자)이 오류처럼 보였다 → '점수 미산출'. */}{risk.score===null||risk.level==='판단 보류'?<b>점수 미산출<small> · 자료 부족</small></b>:<b>보조지수 {risk.score}<small>/100</small></b>}<p>{scenario==='호우주의보'?`관측만으로는 ${risk.level} · 기상청 호우주의보 발효 중이라 저지대·하천변을 점검하세요.`:risk.actions?.[0]??'저지대와 침수·통제 구간을 확인하세요.'}</p></section><article><CloudRain/><span>관측 강수</span><strong>{data.weather.currentRainfall}<small>mm/h</small></strong><p>기상청 ASOS 거제 · 실제 관측</p></article><article><CloudRain/><span>다음 1시간 (사후 관측)</span><strong>{data.weather.expectedRainfall1h}<small>mm</small></strong><p>실제로 내린 비 · 점수에 넣지 않은 참고값</p></article><article><Waves/><span>하천 수위</span><strong>{data.weather.riverLevel}<small>m</small></strong><p>고현천 독봉교 · 실제 관측 · 심각 3.07m</p></article></div>
 <details className="official-alert-compact phase-demo"><summary><MessageSquareWarning size={18}/>당시 실제 재난문자 · {moment.alert.sender} · {kstCaseTime(moment.alert.sentAt)}</summary><p>{moment.alert.text}</p><p>2026년 8월에 실제로 발송된 문자입니다. 지금 발송되는 문자가 아닙니다.</p></details>
 <div className="control-region-grid"><div className="control-side-col"><NowTodoPanel synthetic items={demoTodo} alertSlot={<div className="control-exercise-alert"><MessageIcon/><strong>당시 실제 재난문자</strong><p>{moment.alert.text}</p><small>{moment.alert.sender} · {kstCaseTime(moment.alert.sentAt)} · 지금 발송 아님</small></div>}/>
  <SituationBriefCard facts={situationFacts({region:selected.spec.label,synthetic:true,risk,weather:data.weather,riverStation:'거제시(독봉교)',alerts:realCaseAlerts(scenario),clusters:geoje?Object.values(clusterSummaries).map(s=>s.summary):[],shelters:data.shelters,cctv:patrolLine,forecastActual:true})} point={data.userLocation} onOpinion={setAiStatus}/></div>
  <div className="control-main-col"><section className="desk-card"><header><h2>주변 위험 지도</h2><div className="desk-map-filters"><span className="control-tag synthetic"><Layers size={14}/>재난문자 장소 · 실제 사례</span></div></header><div className="control-live-map"><ControlMap pins={pins} synthetic circles={circles}/></div><div className="control-map-legend"><span>🔵 조회 지점</span><span>🟢 등록 대피시설</span><span>🔴 당시 재난문자 위험 장소</span>{geoje&&<span>🟣 제보 몰린 곳(시연)</span>}<span>장소 좌표는 카카오 검색 · 통제 범위 미검증</span></div></section>
  <CctvPatrolPanel key={region} lat={data.userLocation.lat} lng={data.userLocation.lng} level={risk.level} synthetic onSummary={setPatrolLine}/></div></div>
 {geoje&&<ClusterPanel clusters={clusters} summaries={clusterSummaries} decisions={decisions} busy={clusterBusy} synthetic note={GEOJE_DEMO_NOTE+' · 등록하면 시민 앱 지도에 "확인된 위험 구간"으로 보입니다(이 기기, 시연)'} onRegister={registerCluster} onIgnore={c=>setDecisions(d=>({...d,[c.id]:'ignored'}))}/>}<RegionDetailRow zones={data.riskZones} shelters={data.shelters} synthetic onAllShelters={()=>go('shelters')}/></>}
 {view==='analysis'&&<ControlEvidence risk={risk} synthetic onMore={()=>go('more')} zones={data.riskZones} point={data.userLocation} currentRain={data.weather.currentRainfall} riverLevel={data.weather.riverLevel} expectedRain={data.weather.expectedRainfall1h} realCase={caseEvidence}/>}
 {view==='sources'&&<ControlSources data={data} caseLabel={`${REAL_CASE_NAME} · ${caseTime}`}/>}
 {view==='reviews'&&<ControlReviews key={region+scenario} region={selected.spec.label}/>}
 {view==='incidents'&&<IncidentBoard key={'incidents'+region+scenario+clusterSeeds.length} mode="demo" demoLabel={`실제 사례 · ${selected.spec.label} ${caseTime} · 제보는 시연`} demoSeeds={demoSeeds}/>}
 {view==='shelters'&&<>{geoje&&<section className="desk-card shelter-context-demo"><header><h2><Building2 size={19}/>대피소 주변 상황 · 거제</h2><small>{GEOJE_CONTEXT_DEMO_NOTE}</small></header><ul>{geojeContexts.map(({shelter,context})=><li key={shelter.id}><strong>{shelter.name}</strong><ShelterContextView context={context} synthetic/><ShelterCctv lat={shelter.lat} lng={shelter.lng} synthetic/></li>)}</ul></section>}<div className="control-synthetic-facilities"><h2><Building2/>고현동 등록 대피시설</h2>{data.shelters.map(s=><article key={s.id}><strong>{s.name}</strong><span>등록 정원 {s.capacity}명</span><small>당시 개방·빈자리·출입구 기록 없음</small>{Number.isFinite(s.lat)&&Number.isFinite(s.lng)&&<ShelterCctv lat={s.lat} lng={s.lng} synthetic/>}</article>)}</div><ArchiveFacilities point={data.userLocation} regionLabel={selected.spec.label}/></>}
 {view==='more'&&<ControlMore/>}
 </>}
 <footer className="desk-footer control-footer"><strong>침수벨(RainPath)</strong><small>실제 사례 재현 화면({REAL_CASE_NAME}) · 지금 상황 아님 · 시민 제보·CCTV·대피소 운영 상태는 시연 · 공식 재난문자·대피명령·현장 통제가 우선합니다.</small></footer>
 </main></div></div>;
}
function MessageIcon(){return <TriangleAlert size={20}/>;}
