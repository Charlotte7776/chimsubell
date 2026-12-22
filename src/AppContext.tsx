import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, ReactNode } from 'react';
import type { DemoState, LiveFloodZone, LiveLoadingSources, LiveRoute, LiveSnapshot, MockData, ServiceStatus, Shelter, ShelterRecommendation, UserLocation } from './types';
import { fetchLiveUpdates, fetchServiceStatus, fetchVehicleRoute } from './services/api';
import { safeLocalStorage } from './polyfills';
import { readConfirmedZones, CONFIRMED_ZONES_KEY } from './domain/confirmedZones';
import { initialReception, liveReceptionReducer } from './domain/liveReception';
import { assessRisk, isFresh } from './domain/risk';
import { scenarioData, scenarioRoute } from './domain/demo';
import { rankShelters } from './domain/shelter';
import { trainingData, trainingFlowRoute } from './domain/trainingFlow';
import {currentLiveValues} from './domain/livePresentation';
import {recordScreenNavigation, screenFromUrl, URL_SCREENS} from './domain/screenHistory';
import { TRAINING_READY, TRAINING_STEP_KEY, parseTrainingMessage, trainingFromSearch } from './domain/trainingSync';
import type {ScreenType} from './domain/screenHistory';
import {applyFacilityCheck, communityIsFresh, routeDestination, type CommunitySnapshot} from './domain/operations';
import {distanceMeters} from './domain/routing';
import {startBackgroundRefresh} from './services/backgroundRefresh';
import {RequestSession} from './services/requestSession';
import {gpsCoordinates} from './domain/gpsLocation';
import {LocationConsent} from './services/locationConsent';
import {LocationConsentDialog} from './components/LocationConsentDialog';
import {readLastLocation,saveLastLocation,LAST_LOCATION_LABEL} from './domain/lastLocation';
import {rollForecast,nextForecastBoundary} from './domain/forecastRoll';

export type {ScreenType} from './domain/screenHistory';
const DEFAULT_LOCATION={lat:34.8806,lng:128.6211};
const demoStates:DemoState[]=['평상시','호우주의보','침수위험','도로 통제','GPS 권한 거부','네트워크 연결 끊김','대피경로 재탐색','과거 사건: 오송','과거 사건: 거제'];
const initialParam=<T extends string>(name:string,allowed:T[],fallback:T)=>{const value=new URLSearchParams(window.location.search).get(name) as T|null;return value&&allowed.includes(value)?value:fallback;};
interface AppContextType {
  community:CommunitySnapshot|null; communityError:string|null;
  trainingStep:number|null;
  currentScreen:ScreenType; navigate:(screen:ScreenType)=>void;
  demoState:DemoState; setDemoState:(state:DemoState)=>void; mockData:MockData;
  isDriverMode:boolean; setDriverMode:(val:boolean)=>void; liveData:LiveSnapshot|null;
  hasGpsLocation:boolean; serviceStatus:ServiceStatus|null; isLiveLoading:boolean; liveLoadingSources:LiveLoadingSources; gpsLoading:boolean;
  liveError:string|null; refreshLiveData:(location?:Pick<UserLocation,'lat'|'lng'>)=>Promise<void>;
  chooseLocation:(location:Pick<UserLocation,'lat'|'lng'>,options?:{remember?:boolean})=>Promise<void>;
  requestCurrentLocation:(options?:{consented?:boolean})=>Promise<boolean>; liveRoute:LiveRoute|null; routeLoading:boolean;
  requestLocationTracking:()=>Promise<boolean>;
  routeError:string|null; loadVehicleRoute:()=>Promise<void>; selectedShelter:Shelter|undefined;
  shelterRecommendations:ShelterRecommendation[]; selectedShelterRecommendation:ShelterRecommendation|undefined;
  selectShelter:(id:string)=>void; routeExpired:boolean;
}
// 11-01: OfficialAlertFeed 가 Provider 밖에서도 안전하게 읽을 수 있게 내보낸다. 화면 코드는 useAppContext()를 쓴다.
export const AppContext=createContext<AppContextType|undefined>(undefined);
export function AppProvider({children}:{children:ReactNode}) {
  // 11-26 Codex P3: training 값이 틀려도(빈 값·5·x) 합성 호우 화면으로 바뀌던 문제. 0~4일 때만 훈련으로 연다.
  const [trainingStep,setTrainingStep]=useState<number|null>(()=>trainingFromSearch(window.location.search));
  const [currentScreen,setCurrentScreen]=useState<ScreenType>(()=>initialParam('screen',URL_SCREENS,'home'));
  const [demoState,setDemo]=useState<DemoState>(()=>trainingFromSearch(window.location.search)!==null?'호우주의보':initialParam('scenario',demoStates,'평상시'));
  const [isDriverMode,setDriverMode]=useState(false);
  const navigate=useCallback((screen:ScreenType)=>{
    recordScreenNavigation(window.location.href,screen,(data,title,url)=>window.history.pushState(data,title,url));
    setCurrentScreen(screen);
    if(!['driver','route','nav'].includes(screen))setDriverMode(false);
  },[]);
  useEffect(()=>{
    const back=()=>{
      const screen=screenFromUrl(window.location.href);
      setCurrentScreen(screen);
      if(!['driver','route','nav'].includes(screen))setDriverMode(false);
    };
    window.addEventListener('popstate',back);
    return()=>window.removeEventListener('popstate',back);
  },[]);
  const [reception,receiveLive]=useReducer(liveReceptionReducer,initialReception);
  const rawLiveData=reception.snapshot,liveLoadingSources=reception.pending;
  const isLiveLoading=Object.values(liveLoadingSources).some(Boolean);
  const [hasGpsLocation,setHasGpsLocation]=useState(false);
  const [gpsLoading,setGpsLoading]=useState(false);
  const gpsRequests=useRef(new RequestSession());
  const locationConsent=useRef(new LocationConsent());
  const [locationConsentMode,setLocationConsentMode]=useState<'once'|'tracking'|null>(null);
  const cancelLocationConsent=useCallback(()=>{locationConsent.current.cancel();setLocationConsentMode(null);},[]);
  useEffect(()=>()=>{locationConsent.current.cancel();gpsRequests.current.invalidate();},[]);
  useEffect(()=>{cancelLocationConsent();},[currentScreen,cancelLocationConsent]);
  const [serviceStatus,setServiceStatus]=useState<ServiceStatus|null>(null);
  const [uiError,setLiveError]=useState<string|null>(null);
  const liveError=uiError??reception.error;
  const [liveRoute,setLiveRoute]=useState<LiveRoute|null>(null);
  const [routeLoading,setRouteLoading]=useState(false);
  const [routeError,setRouteError]=useState<string|null>(null);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const chosenShelterRef=useRef<Shelter|undefined>(undefined);
  const [clock,setClock]=useState(Date.now());
  // 12-09: 예보 대상 시각(정각)이 지나면 같은 발표의 다음 시각 값으로 넘긴다(새 자료가 오기 전 '예보 미확인' 공백 방지).
  const rolledAt=rollForecast(rawLiveData?.weather,clock)?.forecastAt;
  const liveData=useMemo(()=>rawLiveData&&rawLiveData.weather?{...rawLiveData,weather:rollForecast(rawLiveData.weather,clock)}:rawLiveData,[rawLiveData,rolledAt]);
  useEffect(()=>{const at=nextForecastBoundary(liveData?.weather,Date.now());if(at===null)return;const timer=setTimeout(()=>setClock(Date.now()),at-Date.now()+500);return()=>clearTimeout(timer);},[liveData?.weather]);
  const [community,setCommunity]=useState<CommunitySnapshot|null>(null),[communityError,setCommunityError]=useState<string|null>(null);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const [floodZone,setFloodZone]=useState<LiveFloodZone|undefined>(undefined);
  // 12-09 사용자 요청: 마지막으로 확인·선택한 위치(이 기기 저장)에서 시작한다. 없으면 기존 기본 위치(거제).
  const [startLocation]=useState(()=>readLastLocation(safeLocalStorage())??DEFAULT_LOCATION);
  const addressFor=(p:{lat:number;lng:number})=>p.lat===DEFAULT_LOCATION.lat&&p.lng===DEFAULT_LOCATION.lng?'경남 거제시 · 기본 조회 위치':p.lat===startLocation.lat&&p.lng===startLocation.lng?LAST_LOCATION_LABEL:'선택 위치 · 주소 확인 중';
  const location=useRef(startLocation),requestId=useRef(0),routeId=useRef(0);
  const liveAbort=useRef<AbortController|null>(null);
  const liveEnabled=trainingStep===null&&demoState==='평상시';
  const routeRecheckNeeded=useRef(false);
  const clearRoute=useCallback(()=>{routeId.current++;setLiveRoute(null);setRouteError(null);setRouteLoading(false);},[]);
  const refreshLiveData=useCallback(async(next=location.current)=>{
    const id=++requestId.current;
    liveAbort.current?.abort();
    const controller=new AbortController();liveAbort.current=controller;
    const changed=next.lat!==location.current.lat||next.lng!==location.current.lng;
    location.current=next;
    if(changed){routeRecheckNeeded.current=false;clearRoute();}
    receiveLive({type:'begin',generation:id,location:{...next,address:addressFor(next)}});
    setLiveError(null);
    try {
      await fetchLiveUpdates(next,event=>{
        if(id===requestId.current&&!controller.signal.aborted){receiveLive({type:'update',generation:id,event});setClock(Date.now());}
      },controller.signal);
    } catch(error) {
      if(id===requestId.current)receiveLive({type:'failure',generation:id,message:error instanceof Error?error.message:'기관별 자료 수신이 중단되었습니다.',at:new Date().toISOString()});
    } finally {if(id===requestId.current)liveAbort.current=null;}
  },[clearRoute]);
  useEffect(()=>{
    if(!liveEnabled)return;
    setOnline(navigator.onLine);
    if(navigator.onLine)fetchServiceStatus().then(setServiceStatus).catch(()=>{});
    if(navigator.onLine&&!liveAbort.current)void refreshLiveData();
    const stopRefresh=startBackgroundRefresh(()=>refreshLiveData(),()=>document.visibilityState!=='visible'||!navigator.onLine||!!liveAbort.current,120000);
    const tick=setInterval(()=>setClock(Date.now()),30000);
    const onOnline=()=>{setOnline(true);void refreshLiveData();};
    // 11-23 숨겨 둔 탭을 다시 열면 2분을 기다리지 않고 바로 새로 받는다(오래 열어 둔 관제 화면에 "확인 필요"가 남지 않게).
    let lastVisibleRefresh=Date.now();
    const onVisible=()=>{if(document.visibilityState!=='visible'||!navigator.onLine||liveAbort.current||Date.now()-lastVisibleRefresh<60000)return;lastVisibleRefresh=Date.now();void refreshLiveData();};
    document.addEventListener('visibilitychange',onVisible);
    const onOffline=()=>{setOnline(false);setLiveError('네트워크 연결이 끊겨 최신 위험정보를 확인할 수 없습니다.');liveAbort.current?.abort();receiveLive({type:'failure',generation:requestId.current,message:'네트워크 연결이 끊겨 이 자료를 갱신하지 못했습니다.',at:new Date().toISOString()});requestId.current++;clearRoute();};
    window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);
    return()=>{stopRefresh();clearInterval(tick);requestId.current++;routeId.current++;liveAbort.current?.abort();liveAbort.current=null;window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline);document.removeEventListener('visibilitychange',onVisible);};
  },[refreshLiveData,liveEnabled]);
  useEffect(()=>{
    if(trainingStep!==null||demoState!=='평상시'){setCommunity(null);setCommunityError(null);return;}
    let active=true;let controller:AbortController|null=null;
    setCommunity(null);
    const update=async()=>{
      if(!navigator.onLine)return;
      controller?.abort();controller=new AbortController();
      const signal=controller.signal,timer=setTimeout(()=>controller?.signal===signal&&controller.abort(),10000);
      try{
        const asked={lat:location.current.lat,lng:location.current.lng};
        const query=new URLSearchParams({lat:String(asked.lat),lng:String(asked.lng)});
        const response=await fetch('/api/community?'+query,{signal});
        if(!response.ok)throw new Error('검토 제보·시설 자료 미수신 · 기존 경로 재확인 필요');
        const value=await response.json();
        if(!Array.isArray(value.hazards)||!Array.isArray(value.facilities)||!Number.isSafeInteger(value.revision)||!communityIsFresh(value))throw new Error('제보·시설 응답 시각·형식 확인 필요');
        if(active&&!signal.aborted){setCommunity({...value,forLocation:asked});setCommunityError(null);}
      }catch(error){if(active&&controller?.signal===signal)setCommunityError(signal.aborted?'검토 제보·시설 수신 지연 · 경로 재확인 필요':error instanceof Error?error.message:'검토 자료 수신 실패');}
      finally{clearTimeout(timer);}
    };
    void update();const interval=setInterval(()=>{if(document.visibilityState==='visible')void update();},60000);
    return()=>{active=false;controller?.abort();clearInterval(interval);};
  },[trainingStep!==null,demoState,liveData?.location.lat,liveData?.location.lng]);
  // 11-23 홍수위험지도 침수 예상 구역: 위치가 바뀔 때 한 번만 묻는다(지도 자료는 거의 안 바뀜). 실패하면 없는 것으로(단계를 내리지 않음).
  useEffect(()=>{
    if(trainingStep!==null||demoState!=='평상시'){setFloodZone(undefined);return;}
    const lat=liveData?.location.lat??location.current.lat,lng=liveData?.location.lng??location.current.lng;
    if(!navigator.onLine)return;
    const controller=new AbortController();
    setFloodZone(undefined);
    fetch('/api/flood-zone?'+new URLSearchParams({lat:String(lat),lng:String(lng)}),{signal:controller.signal})
      .then(r=>r.ok?r.json():null).then((v:LiveFloodZone|null)=>{if(!controller.signal.aborted&&v&&v.ok===true)setFloodZone(v);}).catch(()=>{});
    return()=>controller.abort();
    // 11-23 Codex 지적: 연결이 끊겼다 돌아오면(online) 실패한 구역 조회를 다시 한다.
  },[trainingStep!==null,demoState,liveData?.location.lat,liveData?.location.lng,online]);
  useEffect(()=>{
    if(trainingStep===null)return;
    // 11-26 Codex P2: /demo 단계가 저장소 이벤트로만 와서, 저장이 막히거나 iframe이 늦게 뜨면 화면이 첫 단계에 남았다.
    // 부모 창의 postMessage(같은 출처만)도 받고, 열릴 때 저장된 최근 단계를 한 번 읽는다.
    const apply=(step:number|null)=>{if(step===null)return;setTrainingStep(prev=>{if(prev!==step){setSelectedId(null);clearRoute();}return step;});};
    const receive=(e:StorageEvent)=>{if(e.key!==TRAINING_STEP_KEY||!e.newValue)return;apply(parseTrainingMessage(e.newValue));};
    const onMessage=(e:MessageEvent)=>{if(e.origin!==window.location.origin)return;apply(parseTrainingMessage(e.data));};
    try{const saved=safeLocalStorage()?.getItem(TRAINING_STEP_KEY);if(saved&&window.parent!==window)apply(parseTrainingMessage(saved,Date.now()));}catch{/* 저장소 막힘 */}
    window.addEventListener('storage',receive);window.addEventListener('message',onMessage);
    try{if(window.parent!==window)window.parent.postMessage({type:TRAINING_READY},window.location.origin);}catch{/* 다른 출처 부모 */}
    return()=>{window.removeEventListener('storage',receive);window.removeEventListener('message',onMessage);};
  },[trainingStep!==null,clearRoute]);
  const locateCurrentPosition=useCallback(()=>new Promise<boolean>(resolve=>{
    gpsRequests.current.invalidate();
    const scope=gpsRequests.current.begin();
    const finish=(value:boolean)=>{if(scope.isCurrent())setGpsLoading(false);scope.dispose();resolve(value);};
    scope.signal.addEventListener('abort',()=>finish(false),{once:true});
    if(!window.isSecureContext||!navigator.geolocation){setLiveError('위치 확인은 HTTPS 또는 localhost 브라우저에서 사용할 수 있습니다.');finish(false);return;}
    setGpsLoading(true);setLiveError(null);
    navigator.geolocation.getCurrentPosition(position=>{
      if(!scope.isCurrent())return;
      let next:Pick<UserLocation,'lat'|'lng'>;
      try{next=gpsCoordinates(position.coords);}catch{setLiveError('유효한 대한민국 위치를 확인하지 못했습니다. 위치를 다시 확인하거나 조회 위치를 직접 선택하세요.');finish(false);return;}
      setHasGpsLocation(true);saveLastLocation(safeLocalStorage(),next);setTrainingStep(null);setDemo('평상시');setSelectedId(null);chosenShelterRef.current=undefined;clearRoute();
      // GPS is complete once coordinates arrive, not when the slowest agency finishes.
      void refreshLiveData(next);finish(true);
    },error=>{
      if(!scope.isCurrent())return;
      setLiveError(error.code===1?'위치 권한이 차단되었습니다. 브라우저의 사이트 위치 권한을 허용해 주세요.':error.code===2?'기기의 위치 서비스가 현재 위치를 확인하지 못했습니다.':'위치 확인 시간이 초과되었습니다. 다시 시도해 주세요.');
      finish(false);
    },{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
  }),[refreshLiveData,clearRoute]);
  const confirmLocationUse=useCallback(async(mode:'once'|'tracking',onApproved:()=>boolean|Promise<boolean>)=>{
    // Cancel any old acquisition before opening a new, non-persistent consent.
    gpsRequests.current.invalidate();setGpsLoading(false);
    const ticket=locationConsent.current.request();setLocationConsentMode(mode);
    const approved=await ticket.result;
    if(!approved||!ticket.isCurrent())return false;
    return onApproved();
  },[]);
  // 11-12 사용자 의견(위치 확인 3번은 피로): 첫 방문 소개 창의 '예, 동의합니다'가 이번 1회 요청의 동의이므로
  // 그 버튼에서 온 요청만 같은 질문을 다시 띄우지 않는다. 다른 GPS 버튼은 그대로 매번 1회 확인한다.
  const requestCurrentLocation=useCallback((options?:{consented?:boolean})=>options?.consented===true?locateCurrentPosition():confirmLocationUse('once',locateCurrentPosition),[confirmLocationUse,locateCurrentPosition]);
  const requestLocationTracking=useCallback(()=>confirmLocationUse('tracking',()=>true),[confirmLocationUse]);
  // 11-20 관제 탭에서 "사건으로 등록"하면 열린 시민 앱 탭에도 바로 반영(30초 갱신을 기다리지 않음).
  useEffect(()=>{const onStorage=(e:StorageEvent)=>{if(e.key===CONFIRMED_ZONES_KEY)setClock(Date.now());};window.addEventListener('storage',onStorage);return()=>window.removeEventListener('storage',onStorage);},[]);
  const mockData=useMemo<MockData>(()=>{
    if(trainingStep!==null)return trainingData(trainingStep);
    // 11-19 거제 시연: 관제에서 확정한 묶음을 시민 지도 "확인된 위험 구간"으로(같은 기기 저장소, 시연 중에만).
    if(demoState!=='평상시'){const d=scenarioData(demoState);const confirmed=readConfirmedZones(safeLocalStorage(),clock);return confirmed.length?{...d,riskZones:[...confirmed,...d.riskZones]}:d;}
    const risk=assessRisk({weather:online?liveData?.weather??{ok:false}:{ok:false},river:online?liveData?.river??{ok:false}:{ok:false},traffic:online?liveData?.traffic??{ok:false}:{ok:false},flood:floodZone},clock);
    const projection=currentLiveValues(liveData,clock,!online);
    const reviewed=online&&communityIsFresh(community,clock);
    // 11-23 Codex 지적: 관제 공개 자료 수신이 3분 넘게 끊기면 '폐쇄·침수' 기록까지 버려 그 대피소가 다시 추천됐다.
    // 수신이 오래돼도 폐쇄 기록은 그 기록의 유효기간(applyFacilityCheck가 확인)까지 유지한다. '개방' 기록은 최신 수신일 때만 쓴다.
    // 11-24 Codex 점검: 침수 기록은 operation='unknown'+access='blocked'(+flooded)라 'closed'만 남기면 사라졌다 → 접근 차단·남은 자리 0·침수도 제한 기록으로 유지.
    const restrictive=(f:{operation?:string;access?:string;remainingPlaces?:number|null;flooded?:boolean})=>f.operation==='closed'||f.access==='blocked'||f.remainingPlaces===0||f.flooded===true;
    const facilityCheckFor=(id:string)=>{const f=community?.facilities.find(x=>x.shelterId===id);return f&&(reviewed||(online&&restrictive(f as never)))?f:undefined;};
    return {
      userLocation:liveData?.location??{...location.current,address:addressFor(location.current)},
      ...projection,
      // 확인된 위험 구간도 수신이 오래됐다는 이유로 지우지 않는다(각 구간의 만료 시각까지 유지 — 위험을 남기는 쪽).
      riskZones:[...projection.riskZones,...(online&&community?community.hazards.filter(z=>Date.parse(z.expiresAt??'')>clock):[])],
      shelters:projection.shelters.map(s=>applyFacilityCheck(s,facilityCheckFor(s.id),clock)),
      routes:[],aiAnalysis:risk,
      lastUpdated:liveData?.updatedAt?new Date(liveData.updatedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}):'수신 대기',
    };
  },[demoState,liveData,clock,online,trainingStep,community,floodZone]);
  // 11-26 Codex P2: 이 기기에 저장된 확인 구간이 깨져 있어도 화면 전체가 멈추지 않게, 그 구간만 빼고 다시 계산한다.
  const shelterRecommendations=useMemo(()=>{try{return rankShelters(mockData.shelters,mockData.riskZones,clock);}catch(error){const kept=mockData.riskZones.filter(z=>!z.id.startsWith('confirmed:'));if(kept.length===mockData.riskZones.length)throw error;return rankShelters(mockData.shelters,kept,clock);}},[mockData.shelters,mockData.riskZones,clock]);
  const selectedShelter=shelterRecommendations.find(s=>s.eligible&&s.shelter.id===selectedId)?.shelter??shelterRecommendations.find(s=>s.eligible)?.shelter;
  const selectedShelterRecommendation=shelterRecommendations.find(item=>item.shelter.id===selectedShelter?.id);
  const dataRef=useRef(mockData),targetRef=useRef(selectedShelter),demoRef=useRef(demoState);
  dataRef.current=mockData;targetRef.current=selectedShelter;demoRef.current=demoState;
  const selectShelter=useCallback((id:string)=>{routeRecheckNeeded.current=false;chosenShelterRef.current=dataRef.current.shelters.find(s=>s.id===id);setSelectedId(id);clearRoute();},[clearRoute]);
  const setDemoState=useCallback((state:DemoState)=>{cancelLocationConsent();gpsRequests.current.invalidate();setGpsLoading(false);routeRecheckNeeded.current=false;setTrainingStep(null);setDemo(state);setSelectedId(null);chosenShelterRef.current=undefined;clearRoute();},[clearRoute,cancelLocationConsent]);
  const chooseLocation=useCallback(async(coords:Pick<UserLocation,'lat'|'lng'>,options?:{remember?:boolean})=>{
    // 시민 앱의 '지역 직접 선택'만 기억한다(관제 화면에서 지역을 눌러 보는 것은 시민 시작 위치를 바꾸지 않음).
    if(options?.remember)saveLastLocation(safeLocalStorage(),coords);
    setHasGpsLocation(false);setDemoState('평상시');await refreshLiveData(coords);
  },[refreshLiveData,setDemoState]);
  const loadVehicleRoute=useCallback(async()=>{
    const target=targetRef.current,data=dataRef.current;
    clearRoute();
    if(!online){setRouteError('네트워크 연결을 복구한 뒤 경로를 다시 검사해 주세요.');return;}
    if(!target){setRouteError('대피시설 데이터를 먼저 불러와 주세요.');return;}
    const id=++routeId.current;setRouteLoading(true);
    try {
      const result=trainingStep!==null?trainingFlowRoute(data,target):demoRef.current!=='평상시'?scenarioRoute(data,target):await fetchVehicleRoute(location.current,routeDestination(target),target.id);
      if(id===routeId.current)setLiveRoute(result);
    } catch(error) {
      if(id===routeId.current)setRouteError(error instanceof Error?error.message:'경로를 불러오지 못했습니다.');
    } finally {if(id===routeId.current)setRouteLoading(false);}
  },[clearRoute,online,trainingStep]);
  const routeExpired=!!liveRoute&&(!online||!isFresh(liveRoute.checkedAt,5,clock)||!Number.isFinite(Date.parse(liveRoute.expiresAt))||clock>=Date.parse(liveRoute.expiresAt)||demoState==='네트워크 연결 끊김'||
    !liveRoute.demo&&(!communityIsFresh(community,clock)||!!communityError||community?.revision!==liveRoute.operationsRevision)||
    !liveRoute.demo&&(!selectedShelter||!liveRoute.destination||distanceMeters(liveRoute.destination,routeDestination(selectedShelter,clock))>5)||
    !liveRoute.demo&&(!mockData.aiAnalysis.factors?.find(f=>f.id==='rain')?.available||!mockData.aiAnalysis.factors?.find(f=>f.id==='traffic')?.available));
  const previousRouteInputs=useRef<{weather:LiveSnapshot['weather'];river:LiveSnapshot['river'];traffic:LiveSnapshot['traffic']}|null>(null);
  useEffect(()=>{
    if(trainingStep!==null||demoState!=='평상시'){routeRecheckNeeded.current=false;previousRouteInputs.current=null;return;}
    if(!liveData)return;
    const previous=previousRouteInputs.current;
    const changed=!previous||previous.weather!==liveData.weather||previous.river!==liveData.river||previous.traffic!==liveData.traffic;
    previousRouteInputs.current={weather:liveData.weather,river:liveData.river,traffic:liveData.traffic};
    const settled=!liveLoadingSources.weather&&!liveLoadingSources.river&&!liveLoadingSources.traffic;
    if(changed&&liveRoute&&!liveRoute.demo){
      // Clear an old candidate when a new critical input arrives. Coalesce the
      // automatic recheck instead of issuing a directions call for every packet.
      routeRecheckNeeded.current=true;clearRoute();
    }
    if(settled&&routeRecheckNeeded.current){routeRecheckNeeded.current=false;if(!routeLoading)void loadVehicleRoute();}
  },[liveData?.weather,liveData?.river,liveData?.traffic,liveLoadingSources.weather,liveLoadingSources.river,liveLoadingSources.traffic,liveRoute,routeLoading,loadVehicleRoute,clearRoute,trainingStep,demoState]);
  return <AppContext.Provider value={{community,communityError,trainingStep,currentScreen,navigate,demoState,setDemoState,mockData,isDriverMode,setDriverMode,liveData,hasGpsLocation,serviceStatus,isLiveLoading,liveLoadingSources,gpsLoading,liveError,refreshLiveData,chooseLocation,requestCurrentLocation,requestLocationTracking,liveRoute,routeLoading,routeError,loadVehicleRoute,selectedShelter,shelterRecommendations,selectedShelterRecommendation,selectShelter,routeExpired}}>{children}{locationConsentMode&&<LocationConsentDialog tracking={locationConsentMode==='tracking'} onCancel={cancelLocationConsent} onConfirm={()=>{setLocationConsentMode(null);locationConsent.current.approve();}}/>}</AppContext.Provider>;
}
export function useAppContext(){const context=useContext(AppContext);if(!context)throw new Error('AppProvider가 필요합니다.');return context;}
