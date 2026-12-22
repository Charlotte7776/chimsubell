import {History as ReplayHistory} from 'lucide-react';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import { Activity, AlertTriangle, ArrowRight, ArrowUpRight, Car, ChevronRight, CloudRain, Database, FlaskConical, Layers, LayoutDashboard, LocateFixed, MapPin, Navigation, RefreshCw, Search, ShieldCheck, Smartphone, Waves } from 'lucide-react';
import { useAppContext } from './AppContext';
import { BrandLogo } from './components/BrandLogo';
import { BRAND } from './domain/brand';
import { MapPanel } from './components/MapPanel';
import { RiskEvidence, displayNumber } from './components/RiskEvidence';
import { RouteResult } from './components/RouteResult';
import { RiverEvidence } from './components/RiverEvidence';
import { DashboardMetric, DashboardRiskSummary, DashboardSources } from './components/DashboardCards';
import { receiptTime } from './components/DataReceptionCard';
import type { DemoState } from './types';
import { RISK_POLICY, RISK_REFERENCES } from './domain/risk';
import { TRAINING_STEPS } from './domain/trainingFlow';
import { dataReception, feedStateLabel } from './domain/dataReception';
import { riverApplicabilityLabel } from './domain/river';
import { homeDisclosure, riverObservationLabel } from './domain/homePresentation';
import { facilityStatusLabel } from './domain/facilityPresentation';
import { OfficialAlertNotice } from './components/OfficialAlertNotice';
import { OfficialAlertPanel, useOfficialAlertFeed } from './components/OfficialAlertFeed';
import { alertCheckLeads, combinedLight, useAlertCheck } from './components/AlertCheckCard';
import { QUERY_LOCATION_PRESETS } from './domain/queryLocations';
import { RainObservationTime } from './components/RainObservationTime';
import { observationTiming } from './domain/observationTiming';
import { ForecastCard } from './components/ForecastCard';
import { ForecastHours } from './components/ForecastHours';
import { NationalDataStatusCard } from './components/NationalDataStatus';
import { LocationPicker } from './components/LocationPicker';
import { LocationIntroduction } from './components/LocationIntroduction';
import { CurrentRegionButton } from './components/CurrentRegionButton';
import './components/nationalDataStatus.css';
import './dashboard.css';
import { ContentTabs } from './components/ContentTabs';
import { ServiceGuide,LocationPrivacyGuide } from './components/ServiceGuide';
import { BookOpen } from 'lucide-react';
import { rainIntensity } from './domain/rainIntensity';
import { RainScaleGuide } from './components/RainIntensityBadge';
import { FacilityPictogram } from './components/FacilityPictogram';
import { EventTimeline, FreshnessBar, InboxPanel, LeadPanel, NationalRegionBar, WhyPanel, regionLabelFor } from './components/DashboardPanels';
import './dashboard-v4.css';
import {Menu,PanelLeftClose,ArrowLeft,X,ClipboardCheck} from 'lucide-react';
import {IncidentBoard} from './control/IncidentBoard';
import {LiveClusterPanel} from './control/LiveClusterPanel';
import {SituationBriefCard} from './control/SituationBriefCard';
import {opinionTodo,type OpinionStatus} from './domain/riskOpinion';
import {focusOpinionCard} from './control/RiskOpinionCard';
import {CctvPatrolPanel} from './control/CctvPatrolPanel';
import {situationFacts} from './domain/situationBrief';
import {FeedWatchBar} from './control/FeedWatchBar';
import {RegionDetailRow} from './control/RegionDetailRow';
import {ShelterStatusPanel} from './control/ShelterStatusPanel';
import {LiveAlertBar,DemoToolsBar} from './control/LiveDemoBar';
import {liveDemoRegion,type LiveDemoRegion} from './control/liveDemoRegions';
import {liveAlertRegions} from './control/liveAlertRegions';
import {NowTodoPanel,OperatorToast,useOperatorAlerts,type TodoItem} from './control/NowTodoPanel';
import {feedChips} from './control/FeedWatchBar';
import {NationalOverview} from './components/NationalOverview';
import {overviewRegion,liveOverviewRows,mergeOverviewRows,parseNationalLiveOverview,type NationalLiveOverview,type NationalObservation} from './domain/nationalOverview';
import './dashboard-national.css';
import {ControlDemo} from './control/ControlDemo';
import {realCaseMoment} from './control/controlFixtures';
import {displayLevel,overrideFor,overrideRaises} from './domain/levelOverride';
import {ControlTopbar,goMode} from './control/ControlTopbar';
import {ControlMore,ControlEvidence} from './control/ControlPanels';
import {ArchiveFacilities} from './control/ArchiveFacilities';
import {floodAlertsOnly} from './domain/officialAlertFeed';
import './control/control.css';
import {RiskShape} from './control/RiskShape';
import './control/control-redesign-1123.css';

type View = 'overview' | 'analysis' | 'shelters' | 'sources' | 'incidents' | 'more';
const views = [
  { id: 'overview' as View, label: '상황 개요', icon: LayoutDashboard, title: '지역 재난 상황', description: '조회 지역과 자료 시각을 확인하고, 지도에서 위험정보와 시설을 검토하세요.' },
  { id: 'analysis' as View, label: '위험 분석', icon: Activity, title: '위험 판단 근거', description: '관측값, 내부 판단 기준과 확인되지 않은 자료를 구분합니다.' },
  { id: 'shelters' as View, label: '대피시설', icon: ShieldCheck, title: '가까운 대피시설', description: '등록 시설을 검토하고 실제 개방 여부와 이동 경로를 확인하세요.' },
  { id: 'sources' as View, label: '데이터 현황', icon: Database, title: '기관별 데이터 현황', description: '자료의 출처와 원래 관측·수신 시각을 확인하세요.' },
  { id: 'incidents' as View, label: '사건 대응', icon: ClipboardCheck, title: '사건 대응 보드', description: '자동 접수된 확인 필요 사건을 담당·조치·회신·완료로 기록하고, 상황 일지와 일일 보고를 남깁니다.' },
  { id: 'more' as View, label: '더보기', icon: BookOpen, title: '더보기', description: '판단 기준·이용 가이드·품질 검증 도구를 확인하세요.' },
];
const locations = QUERY_LOCATION_PRESETS;
const scenarios: DemoState[] = ['평상시', '호우주의보', '침수위험', '도로 통제', '대피경로 재탐색'];

export function Dashboard() {
  const { trainingStep, mockData, liveData, liveLoadingSources, hasGpsLocation, demoState, setDemoState, isLiveLoading, gpsLoading, liveError, refreshLiveData, chooseLocation, requestCurrentLocation, selectedShelter, selectShelter, loadVehicleRoute, liveRoute, routeExpired, shelterRecommendations, community } = useAppContext();
  const [view, setView] = useState<View>(() => {
    const original = new URLSearchParams(window.location.search).get('view');
    const value = (original === 'guide' ? 'more' : original) as View | null;
    return views.some(item => item.id === value) ? value! : 'overview';
  });
  const [overviewTab,setOverviewTab]=useState('situation');
  // 11-24 사용자 요청: 첫 화면은 항상 전국 지도. 지역을 한 번 열면 주소에 남던 scope=region 때문에 다시 열 때 거제로 시작했다.
  // 특정 지역으로 시작하려면 ?demo=<id>를 쓴다(아래 openDemoRegion).
  const [regional,setRegional]=useState(false);
  const [province,setProvince]=useState('');
  const previousPane=useRef({view,regional});
  useEffect(()=>{if(previousPane.current.view!==view||previousPane.current.regional!==regional){document.getElementById('dashboard-content')?.focus({preventScroll:true});window.scrollTo(0,0);}previousPane.current={view,regional};},[view,regional]);
  const [drawerOpen,setDrawerOpen]=useState(()=>window.innerWidth>900);
  const drawerRef=useRef<HTMLElement>(null),menuRef=useRef<HTMLButtonElement>(null);
  const closeDrawer=()=>{setDrawerOpen(false);menuRef.current?.focus();};
  const [previewOnly,setPreviewOnly]=useState(false);
  useEffect(()=>{const controller=new AbortController();fetch('/api/status',{signal:controller.signal}).then(r=>r.ok?r.json():null).then(v=>setPreviewOnly(v?.preview?.mode==='map-only')).catch(()=>{});return()=>controller.abort();},[]);
  useEffect(()=>{if(!drawerOpen)return;const narrow=window.matchMedia('(max-width:900px)').matches;if(narrow)drawerRef.current?.querySelector('button')?.focus();
   const keys=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();closeDrawer();}if(e.key==='Tab'&&window.matchMedia('(max-width:900px)').matches){const nodes=Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')??[]);const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};
   window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);
  },[drawerOpen]);
  const [panel, setPanel] = useState<'facilities' | 'route'>('facilities');
  const [search, setSearch] = useState('');
  const [locationPicker,setLocationPicker] = useState(false);
  const [locationGuide,setLocationGuide] = useState(false);
  // 12-07 AI 의견이 확인 필요(또는 담당자가 단계를 올려 둠)면 "지금 할 일" 맨 위에 한 줄.
  const [aiStatus,setAiStatus] = useState<OpinionStatus|null>(null);
  const [showHazards, setShowHazards] = useState(true), [showShelters, setShowShelters] = useState(true);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [patrolLine, setPatrolLine] = useState<string | null>(null); // 11-23 CCTV 자동 순찰 한 줄 → AI 상황 요약
  const risk = mockData.aiAnalysis;
  const activeView = views.find(item => item.id === view)!;
  const synthetic = trainingStep !== null || demoState !== '평상시';
  const nationalRoot=view==='overview'&&!regional&&trainingStep===null;
  const publicRegion=overviewRegion(mockData.userLocation);
  const row:NationalObservation|null=publicRegion&&(synthetic||liveData?.weather.ok&&!liveLoadingSources.weather)?{
    region:publicRegion,rain:synthetic?mockData.weather.currentRainfall:liveData?.weather.currentRainfall??null,
    observedAt:synthetic?undefined:liveData?.weather.observedAt,synthetic,score:risk.score,level:risk.level
  }:null;
  const rowKey=JSON.stringify(row);
  const [overviewRecords,setOverviewRecords]=useState<{mode:boolean;rows:NationalObservation[]}>({mode:synthetic,rows:[]});
  useEffect(()=>{const next:NationalObservation|null=JSON.parse(rowKey);setOverviewRecords(previous=>({mode:synthetic,rows:next?[...(previous.mode===synthetic?previous.rows:[]).filter(r=>r.region.code!==next.region.code),next]:previous.mode===synthetic?previous.rows:[]}));},[rowKey,synthetic]);
  // 11-01 관제 P1: 전국 상시 수집 결과. 실데이터 전국 화면에서만 5분마다 받는다(서버는 10분 캐시).
  const [liveOverview,setLiveOverview]=useState<{data:NationalLiveOverview|null;failed:boolean;loading:boolean}>({data:null,failed:false,loading:false});
  useEffect(()=>{
    if(synthetic||previewOnly)return;let active=true;
    const load=async()=>{setLiveOverview(s=>({...s,loading:true}));
      try{const r=await fetch('/api/national/overview',{signal:AbortSignal.timeout(45_000)});if(!r.ok)throw Error('overview');const data=parseNationalLiveOverview(await r.json());if(active)setLiveOverview({data,failed:false,loading:false});}
      catch{if(active)setLiveOverview(s=>({data:s.data,failed:true,loading:false}));}};
    void load();const timer=window.setInterval(()=>void load(),5*60_000);
    return()=>{active=false;clearInterval(timer);};
  },[nationalRoot,view,synthetic,previewOnly]);
  // 11-24 '실시간 지역' = 지금 호우특보·침수 주의 이상인 곳(src/control/liveAlertRegions.ts).
  // 11-24 점검: 특보 수신이 오래됨·실패면 마지막 특보로 '실시간 지역'을 만들지 않는다.
  const alertRegions=useMemo(()=>synthetic||previewOnly?[]:liveAlertRegions(liveOverview.data?.warnings.state==='received'?liveOverview.data.warnings.items:[],mergeOverviewRows(liveOverviewRows(liveOverview.data?.rain.districts??[]),overviewRecords.mode===synthetic?overviewRecords.rows:[])),[liveOverview.data,overviewRecords,synthetic,previewOnly]);
  const overviewRows=synthetic?(overviewRecords.mode===synthetic?overviewRecords.rows:[]):mergeOverviewRows(liveOverviewRows(liveOverview.data?.rain.districts??[]),overviewRecords.mode===synthetic?overviewRecords.rows:[]);
  // 11-01 '지금 할 일'·제보/사건 알림(실데이터 관제만). 훅은 시연 분기 return 보다 앞에 둔다.
  const opsAlerts=useOperatorAlerts(!synthetic&&!previewOnly);
  const goNational=()=>{setRegional(false);setView('overview');};
  const openRegion=(r:NationalObservation)=>{setRegional(true);setView('analysis');setOverviewTab('situation');if(!r.synthetic&&r.region.code!==publicRegion?.code)void chooseLocation(r.region);};
  // 11-11 다른 지역 실시간 시연: 칩 또는 ?demo=<id> 로 그 지역을 실시간 조회하고 지역 상황판을 연다.
  const openDemoRegion=(r:LiveDemoRegion)=>{setFocus(null);setDemoState('평상시');setRegional(true);setView('overview');setOverviewTab('situation');void chooseLocation({lat:r.lat,lng:r.lng});};
  useEffect(()=>{const r=liveDemoRegion(new URLSearchParams(window.location.search).get('demo'));if(r&&!synthetic&&!previewOnly)openDemoRegion(r);},[]);
  const demoStep=view==='incidents'?4:view==='analysis'?3:nationalRoot?0:view==='overview'?2:1;
  const observationOptions = { observedAt: liveData?.weather.observedAt, now: Date.now(), synthetic, pending: !synthetic && liveLoadingSources.weather, offline: !navigator.onLine };
  const rainTime = observationTiming(observationOptions);
  const receptions = dataReception(liveData, Date.now(), !navigator.onLine, liveLoadingSources);
  const disclosure = homeDisclosure({ risk, snapshot: liveData, loading: isLiveLoading, pending: liveLoadingSources, synthetic, offline: !navigator.onLine });
  const trafficReady = synthetic || Boolean(risk.factors?.find(factor => factor.id === 'traffic')?.available);
  const shelters = mockData.shelters.filter(shelter => (shelter.name + ' ' + (shelter.address ?? '')).includes(search.trim()));
  const region = Object.entries(locations).find(([, point]) => Math.abs(point.lat - mockData.userLocation.lat) < .0001 && Math.abs(point.lng - mockData.userLocation.lng) < .0001)?.[0] ?? 'custom';
  const feeds = [
    { id: 'weather', name: '강수 관측·예보', provider: '기상청', time: liveData?.weather.observedAt, detail: liveData?.weather.message ?? '초단기 실황 및 시간대별 강수예보' },
    { id: 'river', name: '하천 수위', provider: liveData?.river.transport === 'nakdong-public' ? '낙동강홍수통제소 · 대체 수신' : '홍수통제소', time: liveData?.river.observedAt, detail: liveData?.river.ok ? `${liveData.river.stationName ?? '관측소 미확인'}${liveData.river.riverName ? ' · ' + liveData.river.riverName : ''} · ${riverApplicabilityLabel(liveData.river)}` : liveData?.river.message },
    { id: 'traffic', name: '도로 침수·통제', provider: 'UTIC', time: liveData?.traffic?.fetchedAt, detail: liveData?.traffic?.ok ? `전국 돌발 ${liveData.traffic.totalCount?.toLocaleString() ?? '미확인'}건 중 주변 위험정보 추출 · 0건은 통행 안전을 의미하지 않습니다.` : liveData?.traffic?.message },
    { id: 'shelters', name: '임시주거시설', provider: '행정안전부', time: liveData?.shelters.fetchedAt, detail: liveData?.shelters.ok ? `전국 ${liveData.shelters.totalCount?.toLocaleString() ?? '미확인'}개 등록 시설 · 실시간 개방 여부·남은 자리 별도 확인` : liveData?.shelters.message },
    { id: 'radar', name: '강수 레이더', provider: '기상청 API허브', time: liveData?.radar.observedAt, detail: receptions.find(item => item.id === 'radar')?.detail },
  ];
  // 11-24 개선안 9: 자료별 위험 판단 반영 여부(보조지수 factors 기준).
  const factorOn=(id:string)=>Boolean(risk.factors?.find(f=>f.id===id)?.available);
  const feedUse=(id:string):{label:string;tone:'on'|'off'|'ref'}=>id==='weather'?(factorOn('rain')||factorOn('forecast')?{label:'반영 (강수 35%·예보 25%)',tone:'on'}:{label:'제외 · 자료 없음',tone:'off'}):id==='river'?(factorOn('river')?{label:'반영 (하천 20%)',tone:'on'}:{label:'제외 · 유역 미확인',tone:'off'}):id==='traffic'?(factorOn('traffic')?{label:'반영 (도로 20%)',tone:'on'}:{label:'제외 · 자료 없음',tone:'off'}):id==='shelters'?{label:'대피 안내에 사용 · 점수 미반영',tone:'ref'}:{label:'참고만 · 점수 미반영',tone:'ref'};

  useEffect(() => {
    if(synthetic&&trainingStep===null)return;
    const url = new URL(window.location.href);
    if (view === 'overview') url.searchParams.delete('view'); else url.searchParams.set('view', view);
    url.searchParams.delete('scope');
    window.history.replaceState(null, '', url);
  }, [view,regional,synthetic,trainingStep]);
  useEffect(() => { if (panel === 'route' && selectedShelter) void loadVehicleRoute(); }, [panel, selectedShelter?.id, demoState, loadVehicleRoute]);
  useEffect(() => { if (trainingStep !== null) setPanel('route'); }, [trainingStep]);
  // A selected hazard belongs to the previous query location, not the new region.
  useEffect(() => { setFocus(null); }, [mockData.userLocation.lat,mockData.userLocation.lng]);
  const chooseShelter = (id: string) => { selectShelter(id); setPanel('route'); setOverviewTab('situation'); setRegional(true); setView('overview'); };

  const alertFeed = useOfficialAlertFeed(); // 11-01 공식 재난문자(홈 접이식 줄·신선도 띠·상황판 패널이 같은 조회를 공유)
  // 11-24 Codex 점검: 같은 위치에서 시민 앱(재난문자 + 보조지수)과 관제(보조지수만) 단계가 달랐다 → 최종 단계는 시민 앱과 같은 combinedLight, 보조지수는 따로 표시.
  const alertCheck = useAlertCheck();
  // 12-07 Codex 점검: 담당자가 단계를 올리면 시민 홈은 올린 단계인데 관제 '현재 위험 수준'은 규칙 단계였다 → 같은 displayLevel. AI 비교는 규칙 단계(risk) 그대로.
  const ruleFinal = combinedLight(risk, alertCheck), operatorOverride = !synthetic ? overrideFor(community, mockData.userLocation) : null;
  const finalLevel = displayLevel(ruleFinal, operatorOverride), operatorRaised = overrideRaises(ruleFinal, operatorOverride);
  const alertLeads = alertCheckLeads(risk, alertCheck);
  const metrics = <><DashboardMetric synthetic={synthetic} icon={<CloudRain size={21}/>} intensity={rainIntensity(rainTime.timeUsable ? mockData.weather.currentRainfall : undefined)} label="관측 강수량" value={displayNumber(rainTime.timeUsable ? mockData.weather.currentRainfall : null)} unit="mm/h" detail={!synthetic && !Number.isFinite(mockData.weather.currentRainfall) ? liveLoadingSources.weather ? '강수 관측 조회 중' : '관측 미확인' : '관측 당시 강수량 · 현재 비와 다를 수 있음'} note={synthetic ? '시연용 가상 강수' : '기상청 초단기실황'} timeDisplay={<RainObservationTime {...observationOptions}/>}/>
          <ForecastCard dashboard weather={liveData?.weather} now={observationOptions.now} pending={observationOptions.pending} offline={observationOptions.offline} synthetic={synthetic} syntheticValue={mockData.weather.expectedRainfall1h}/>
          <DashboardMetric icon={<Waves size={21}/>} tone="river" label="인근 하천 수위" value={displayNumber(mockData.weather.riverLevel)} unit="m" detail={synthetic ? '시연용 가상 수위' : Number.isFinite(mockData.weather.riverLevel) ? liveData?.river.stationName ?? '관측소 미확인' : liveLoadingSources.river ? '수위 조회 중' : '수위 미확인'} at={synthetic ? undefined : liveData?.river.observedAt} note={riverObservationLabel(mockData.weather.riverLevelStatus,Boolean(risk.factors?.find(factor => factor.id === 'river')?.available),synthetic)}/>
          <DashboardMetric icon={<ShieldCheck size={21}/>} tone="facilities" label="인근 등록 대피시설" value={!synthetic && receptions.find(feed => feed.id === 'shelters')?.state !== 'received' ? '—' : String(mockData.shelters.length)} unit="곳" detail="개방·남은 자리 별도 확인" at={synthetic ? undefined : liveData?.shelters.fetchedAt} note={synthetic ? '시연용 가상 시설' : liveLoadingSources.shelters ? '시설 목록 조회·갱신 중' : '행정안전부 등록 시설 목록'}/></>;

  const changeScenario=(state:DemoState)=>{const url=new URL(window.location.href);if(state==='평상시'){url.searchParams.delete('scenario');url.searchParams.delete('demoRegion');}else url.searchParams.set('scenario',state);window.history.replaceState(null,'',url);setDemoState(state);};
  // 12-07 점검: 관제 시연은 거제 실제 사례 4개 시점만 있다. 주소로 '과거 사건: 거제'·'GPS 권한 거부'처럼 시민 앱 전용 시연을 열면
  // 관제 화면이 멈췄다 → 관제에 없는 시연이면 실데이터 화면으로 돌린다(그 사이에는 빈 화면 대신 안내 한 줄).
  const controlCase=!!realCaseMoment(demoState);
  useEffect(()=>{if(synthetic&&trainingStep===null&&!controlCase)changeScenario('평상시');},[synthetic,trainingStep,controlCase]); // eslint-disable-line react-hooks/exhaustive-deps
  if(synthetic&&trainingStep===null)return controlCase?<ControlDemo scenario={demoState} onScenario={changeScenario}/>:<main className="control-main"><p role="status">이 시연은 관제 화면에 없어 실데이터 화면으로 돌아갑니다…</p></main>;
  // 11-01 화면 통일: 실데이터도 시연(ControlDemo)과 같은 틀 — 상단 메뉴 하나, 같은 머리글·지역 바·지역 상황판 구성. 서랍 메뉴 없음.
  const headline=finalLevel==='위험'?'침수 위험!':finalLevel==='경계'?'침수 경계':finalLevel??'판단 보류';
  const navItems=views.filter(item=>item.id!=='analysis'||regional||view==='analysis');
  const goView=(id:View)=>{if(id==='overview')goNational();else{if(id==='analysis')setRegional(true);setView(id);}};
  const ops=opsAlerts.summary,feedProblems=feedChips(liveOverview,receptions).filter(c=>c.tone==='bad'||c.tone==='warn');
  const hereRain=liveOverview.data?.rain.districts.find(d=>d.code===publicRegion?.code);
  const heavyCount=(liveOverview.data?.rain.districts??[]).filter(d=>(d.rain60??0)>=30).length;
  // 11-24 Codex 점검: 건수를 못 받았는데 0으로 바꿔 '대기 없음'이 됐다 → 모르면 '—'·'확인 중'.
  const pendingKnown=ops?.pendingReports??community?.pendingCount,pendingReports=pendingKnown??0;
  const feedWaiting=feedChips(liveOverview,receptions).filter(c=>c.tone==='wait').length;
  const aiTodo=opinionTodo(aiStatus);
  const todoItems:TodoItem[]=[
    ...(aiTodo?[{id:'ai-opinion',...aiTodo,onClick:focusOpinionCard}]:[]),
    {id:'incidents',label:'열린 사건',value:ops?`${ops.open}건`:'—',detail:ops?`확인 필요 ${ops.needsCheck} · 심각 ${ops.high}${ops.overdue?` · 기한 지남 ${ops.overdue}`:''}`:'건수 확인 중',tone:ops&&(ops.needsCheck>0||ops.high>0)?'urgent':'ok',onClick:()=>setView('incidents')},
    {id:'reports',label:'시민 제보 검토 대기',value:pendingKnown===undefined?'—':`${pendingReports}건`,detail:pendingKnown===undefined?'건수 확인 중':pendingReports?'운영자 검토 필요 · 전체 지역':'대기 없음 · 전체 지역',tone:pendingKnown===undefined?'info':pendingReports?'warn':'ok',onClick:()=>{window.location.href='/operations?mode=live';}},
    {id:'rain',label:'이 지역 60분 강수',value:hereRain?`${hereRain.rain60??hereRain.rainHr1??'—'} mm`:'—',detail:`전국 30 mm 이상 ${heavyCount}곳`,tone:(hereRain?.rain60??0)>=30?'urgent':(hereRain?.rain60??0)>=10||heavyCount?'warn':'info',onClick:goNational},
    {id:'feeds',label:'자료 수신 문제',value:`${feedProblems.length}개`,detail:feedProblems.length?feedProblems.map(c=>c.label).join(' · '):feedWaiting?`조회 중 ${feedWaiting}개`:'전 자료 정상',tone:feedProblems.length?'warn':feedWaiting?'info':'ok',onClick:()=>setView('sources')},
  ];
  return <div className="workspace dashboard-v3 dashboard-national control-demo control-live" data-drawer="closed" data-national={nationalRoot} data-view={view}>
    <a href="#dashboard-content" className="desk-skip">본문 바로가기</a>
    <div className="desk-body">
      {/* 11-23 관제 화면 개편(Codex 시안 ①): 네이비 머리줄에 로고·관제 메뉴·데이터 모드를 한 줄로 */}
      {/* 11-24 사용자 요청: 상단 바를 모든 관제 화면에서 같은 ControlTopbar로. 데이터 현황·사건 대응은 '더보기' 안, 시민 제보는 더보기 왼쪽. */}
      <ControlTopbar current={view} mode={demoState} showAnalysis={regional} nationalActive={nationalRoot===(!regional)} badge={pendingReports}
        onNav={id=>{if(id==='reviews'||id==='replay')return false;goView(id as View);return true;}}
        onMode={m=>{setFocus(null);if(m==='과거 사건')goMode(m);else changeScenario(m);}}/>
      {synthetic && <div className="control-demo-strip" role="status"><FlaskConical size={16}/><strong>합성 시연</strong><span>{trainingStep !== null ? `연속 시연 ${trainingStep + 1}/5` : demoState}</span>{trainingStep === null && <button onClick={() => changeScenario('평상시')}>실데이터로 전환</button>}</div>}
      <main id="dashboard-content" className="desk-main control-main" tabIndex={-1}>
        {/* 11-24 개선안 1: 지역 화면은 제목 줄 오른쪽에 '전국 상황 · 지역 바꾸기(접힘) · 새로고침'만 두고, 위험 수준을 바로 아래로 올린다. */}
        <div className="control-heading"><div><span className="control-eyebrow">{nationalRoot?'NATIONAL RAINFALL':view==='overview'?'지역 상황판':'CONTROL CENTER'}</span><h1>{nationalRoot?'전국 강수 상황':view === 'overview' ? `${regionLabelFor(mockData.userLocation).label} 재난 상황` : activeView.title}</h1></div>
          {/* 11-30 Codex UI 상의: 거제 실제 사례가 데이터 모드 드롭다운 안에 숨어 있었다 → 전국 화면 제목 줄에서 한 번에 지역 상황판으로. */}
          {nationalRoot&&!synthetic&&<a className="control-case-link" href={'/dashboard?scenario='+encodeURIComponent('도로 통제')+'&scope=region&demoRegion=geoje'}><ReplayHistory size={17}/>거제 침수 사례 보기 <small>2026.8 실제 기록</small></a>}
          {!nationalRoot&&view!=='incidents'&&<div className="control-region-bar"><button className="control-back-national" onClick={goNational}><ArrowLeft size={18}/><span>전국 상황</span></button>
            <details className="control-region-change"><summary>지역 바꾸기</summary><div className="control-region-change-body"><NationalRegionBar point={mockData.userLocation} disabled={synthetic} onChoose={r => { setFocus(null); setDemoState('평상시'); void chooseLocation({ lat: r.lat, lng: r.lng }); }}/><label><span className="desk-sr-only">바로가기 지역</span><select aria-label="바로가기 지역" value={region} onChange={event => { const point = locations[event.target.value as keyof typeof locations]; if (point) { setFocus(null); setDemoState('평상시'); void chooseLocation(point); } }}>{region === 'custom' && <option value="custom">{hasGpsLocation ? '현재 GPS 위치' : '직접 선택'}</option>}{Object.entries(locations).map(([id, point]) => <option key={id} value={id}>{point.label}</option>)}</select></label><CurrentRegionButton busy={gpsLoading} confirmed={hasGpsLocation&&!synthetic} onClick={()=>setLocationGuide(true)}/><button className="secondary-button" onClick={()=>setLocationPicker(true)}>전국 조회 위치 변경</button></div></details>
            <button className="secondary-button desk-refresh" disabled={isLiveLoading || synthetic} onClick={() => void refreshLiveData()}><RefreshCw size={16} className={!synthetic && isLiveLoading ? 'animate-spin' : ''}/>{!synthetic && isLiveLoading ? '조회 중' : '새로고침'}</button><span className="control-region-time">조회 {mockData.lastUpdated}</span></div>}
        </div>
        {opsAlerts.toast&&<OperatorToast text={opsAlerts.toast} onOpen={()=>{opsAlerts.clearToast();if(/제보/.test(opsAlerts.toast??''))window.location.href='/operations?mode=live';else setView('incidents');}} onClose={opsAlerts.clearToast}/>}
        {previewOnly&&<details className="desk-preview-notice"><summary><Database size={16}/>로컬 미리보기 · 재난자료 미조회</summary><p>이 로컬 미리보기는 지도만 연결하고 기관 자료를 조회하지 않습니다. 키 실패를 뜻하지 않습니다.</p></details>}
        {!synthetic&&!previewOnly&&<FeedWatchBar live={liveOverview} receptions={receptions} onIncidents={()=>setView('incidents')}/>}
        {!synthetic&&!previewOnly&&trainingStep===null&&<LiveAlertBar point={mockData.userLocation} busy={isLiveLoading} showEmpty={nationalRoot}
          alerts={alertRegions} alertsReady={liveOverview.data?(liveOverview.data.warnings.state==='received'&&liveOverview.data.rain.state==='received'?'ready':'failed'):liveOverview.failed?'failed':'loading'} onPickAlert={r=>openDemoRegion({id:r.code,label:r.label,sub:r.sub,lat:r.lat,lng:r.lng,lesson:r.reason})}/>}
        {nationalRoot?<NationalOverview rows={overviewRows} live={synthetic||previewOnly?undefined:liveOverview} synthetic={synthetic} province={province} onProvince={setProvince} onOpen={openRegion} onQuery={r=>{setRegional(true);setView('overview');setDemoState('평상시');void chooseLocation(r);}}/>:view==='incidents'?null:
        (view==='analysis'||view==='overview')&&<div className="control-region-tabs" role="group" aria-label="선택 지역 확인"><button aria-pressed={view==='analysis'} onClick={()=>{setRegional(true);setView('analysis');}}>위험 판단 근거</button><button aria-pressed={view==='overview'} onClick={()=>{setRegional(true);setView('overview');}}>지역 상황판</button></div>}
        {locationPicker&&<LocationPicker onClose={()=>setLocationPicker(false)}/>}
        {locationGuide&&<LocationIntroduction force start="gps" onDone={()=>setLocationGuide(false)}/>}
        {liveError && !synthetic && <div role="alert" className="inline-warning">{liveError}</div>}
        {synthetic && trainingStep !== null && <div className="desk-demo-banner" role="status"><FlaskConical size={18}/><p>{`연속 시연 ${trainingStep + 1}/5 · ${TRAINING_STEPS[trainingStep].title} — ${TRAINING_STEPS[trainingStep].detail}`}</p></div>}
        {view==='incidents'&&<IncidentBoard mode="live"/>}
        {view === 'overview' && !nationalRoot && <>
          <div className="control-metrics"><section className="control-risk-hero" data-level={finalLevel??'판단 보류'} data-alert-lead={alertLeads?'true':undefined}><RiskShape level={finalLevel}/><span>현재 위험 수준 <em className="control-rule-chip">{operatorRaised?`담당자 확인 · 규칙 ${ruleFinal??'판단 보류'}`:alertLeads?'재난문자 + 규칙 판단':'규칙 기반 판단'}</em></span><strong>{headline}</strong><b>보조지수 {displayNumber(risk.score,0)}<small>/100{finalLevel!==risk.level?` · 관측만 ${risk.level??'판단 보류'}`:''}</small></b><p>{alertLeads&&alertCheck.state==='triggered'?`${alertCheck.brief} · 시민 앱 홈·알림과 같은 단계`:disclosure.pending?'자료 확인 중 · 공식 재난문자와 현장 통제를 먼저 확인하세요.':risk.actions?.[0]??'저지대와 침수·통제 구간을 확인하세요.'}</p></section>
            <article><CloudRain/><span>관측 강수</span><strong>{displayNumber(rainTime.timeUsable?mockData.weather.currentRainfall:null)}<small>mm/h</small></strong><p>{synthetic?'시연값':'기상청 초단기실황'}</p></article>
            <article><CloudRain/><span>다음 1시간 예보</span><strong>{displayNumber(mockData.weather.expectedRainfall1h)}<small>mm</small></strong><p>{synthetic?'시연값':'기상청 초단기예보'}</p></article>
            <article><Waves/><span>하천 수위</span><strong>{displayNumber(mockData.weather.riverLevel)}<small>m</small></strong><p>{synthetic?'시연값':liveData?.river.stationName??'관측소 미확인'} · {riverObservationLabel(mockData.weather.riverLevelStatus,Boolean(risk.factors?.find(factor => factor.id === 'river')?.available),synthetic,!!liveData?.river.standardWatershed)}</p></article></div>
          {/* 11-24 개선안 1: 공식 재난문자 상태는 항상 보이되(안전 규칙), 위험 수준 띠 바로 아래 얇은 한 줄로. */}
          <OfficialAlertNotice compact/>
          {/* 11-24 개선안 5: '지금 할 일'을 오른쪽 맨 위(좁은 화면에서는 지도보다 먼저). 화면 순서 = 코드 순서. */}
          <div className="control-region-grid"><div className="control-side-col"><NowTodoPanel items={todoItems} synthetic={synthetic} alertSlot={<OfficialAlertPanel view={alertFeed}/>}/>
            <SituationBriefCard facts={situationFacts({region:alertFeed.regionName??'조회 지역',synthetic,risk,weather:mockData.weather,riverStation:synthetic?undefined:liveData?.river.stationName,alerts:floodAlertsOnly(alertFeed.allItems??[]),alertsUnknown:!alertFeed.allItems,shelters:mockData.shelters,cctv:patrolLine})} point={mockData.userLocation} onOpinion={setAiStatus}/></div>
            <div className="control-main-col"><section className="desk-card"><header><h2>주변 위험 지도</h2><div className="desk-map-filters" role="group" aria-label="지도 표시 항목"><button aria-pressed={showHazards} onClick={() => setShowHazards(!showHazards)}><Layers size={15}/>위험구간</button><button aria-pressed={showShelters} onClick={() => setShowShelters(!showShelters)}><ShieldCheck size={15}/>대피시설</button></div></header><div className="control-live-map"><MapPanel showRoute={panel === 'route'} showHazards={showHazards} showShelters={showShelters} focus={focus} referencePins={showHazards ? alertFeed.pins : []} floodLayer/></div><div className="control-map-legend"><span>🔵 조회 위치</span><span>🟢 등록 대피시설</span><span>🔴 위험 도형·추정 범위</span><span>🟦 침수 예상 구역(홍수위험지도 100년 빈도)</span></div></section>
            <CctvPatrolPanel lat={mockData.userLocation.lat} lng={mockData.userLocation.lng} level={risk.level} alertTexts={floodAlertsOnly(alertFeed.items).map(item=>item.text)} synthetic={synthetic} onSummary={setPatrolLine}/></div></div>
          {!synthetic && <LiveClusterPanel/>}
          <RegionDetailRow zones={mockData.riskZones} shelters={(shelterRecommendations.length?shelterRecommendations.map(i=>i.shelter):mockData.shelters).slice().sort((a,b)=>(a.distance??99)-(b.distance??99))} synthetic={synthetic} zonesReady={trafficReady} onZone={zone=>{setFocus(zone as any);setShowHazards(true);}} onShelter={s=>chooseShelter(s.id)} onAllShelters={()=>setView('shelters')}/>
        </>}
        {view === 'analysis' && <ControlEvidence risk={risk} synthetic={synthetic} onMore={()=>setView('more')} zones={mockData.riskZones} point={mockData.userLocation} currentRain={rainTime.timeUsable?mockData.weather.currentRainfall:null} weather={synthetic?undefined:liveData?.weather} river={synthetic?undefined:liveData?.river} riverLevel={mockData.weather.riverLevel} expectedRain={mockData.weather.expectedRainfall1h}/>}
        {view === 'analysis' && <section className="desk-observation-grid" aria-label="관측 지표 상세">{metrics}</section>}
        {view === 'shelters' && <><ShelterStatusPanel shelters={mockData.shelters} synthetic={synthetic}/><ArchiveFacilities point={mockData.userLocation} regionLabel={regionLabelFor(mockData.userLocation).label}/></>}
        {view === 'sources' && <><section className="desk-card desk-source-detail"><div className="desk-card-heading"><div><h2>데이터 수신 현황</h2><p>수신과 위험점수 반영은 서로 다른 지표입니다.</p></div><Database size={20}/></div>{/* 11-24 개선안 9: 기관 · 관측/수신 시각 · 상태 · 판단 반영을 한 표로(기관 연결 구조가 한눈에). */}
          <div className="desk-source-table-wrap"><table className="desk-source-table"><thead><tr><th>자료</th><th>기관</th><th>관측·수신 시각</th><th>수신 상태</th><th>위험 판단 반영</th><th>내용</th></tr></thead><tbody>{feeds.map(feed => { const status = receptions.find(item => item.id === feed.id)!; const used=feedUse(feed.id); return <tr key={feed.id} aria-busy={status.pending}><th scope="row">{status.pending ? <RefreshCw size={15} className="animate-spin"/> : <Database size={15}/>}{feed.name}</th><td>{feed.provider}</td><td>{status.state === 'waiting' ? '대기' : receiptTime(feed.time)}</td><td><span className={`desk-source-status ${status.state}`}>{previewOnly||synthetic?'미조회':feedStateLabel(status)}</span></td><td><span className="desk-source-use" data-use={used.tone}>{used.label}</span></td><td>{previewOnly?'로컬 미리보기에서 조회하지 않습니다.':synthetic?'합성 시연 중 실제 기관 자료 미조회':status.state === 'waiting' ? '응답 대기 중' : status.state !== 'received' ? status.detail : feed.detail ?? '자료 확인 필요'}</td></tr>; })}</tbody></table></div>
          <p className="desk-source-note">위험 판단 반영 = 이 지역 보조지수 계산에 지금 쓰였는지. 수신됐어도 적용 범위가 확인되지 않으면 빼고 계산합니다.</p></section><RiverEvidence/><details className="fold-card"><summary><Database size={22}/>전국 데이터 상세</summary><div className="fold-body"><NationalDataStatusCard/></div></details></>}
        {view==='more'&&<ControlMore/>}
        {!synthetic&&!previewOnly&&trainingStep===null&&<DemoToolsBar point={mockData.userLocation} step={demoStep} busy={isLiveLoading} onPick={openDemoRegion}/>}
        <footer className="desk-footer control-footer"><strong>{BRAND.name}({BRAND.en})</strong><small>출처 기상청·홍수통제소·행정안전부·UTIC·카카오 · 보조 판단이며 공식 재난문자·대피명령·현장 통제가 우선합니다.</small></footer>
      </main>
    </div>
  </div>;
}
