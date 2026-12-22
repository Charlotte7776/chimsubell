import React, { useState } from 'react';
import { useAppContext } from '../AppContext';
import { RefreshCw, ChevronDown, MessageSquareWarning } from 'lucide-react';
import { LocationPicker } from '../components/LocationPicker';
import { homeDisclosure } from '../domain/homePresentation';
import { OfficialAlertNotice } from '../components/OfficialAlertNotice';
import { SeniorHome } from './SeniorHome';
import { useDisplayPreferences } from '../DisplayPreferences';
import { queryLocationLabel } from '../components/queryLocationLabel';
import { LocationIntroduction } from '../components/LocationIntroduction';
import { Skeleton } from '../components/Skeleton';
import { SeniorSpeechButton } from '../components/SeniorSpeechButton';
import { Pictogram } from '../components/Pictogram';
import { seniorSpeechScript } from '../domain/seniorSpeech';
import { HomeObservations } from '../components/HomeObservations';
import { CurrentSituation } from '../components/CurrentSituation';
import { CurrentRegionButton } from '../components/CurrentRegionButton';
import { useAlertCheck, combinedLight } from '../components/AlertCheckCard';
import { useVoiceExtras } from '../components/useShelterPicks';
import { useLevelVibration } from '../components/useLevelVibration';
import { Emergency119 } from '../components/Emergency119';
import { displayLevel, overrideFor } from '../domain/levelOverride';
export function Home(){const {seniorMode}=useDisplayPreferences();return seniorMode ? <SeniorHome/> : <StandardHome/>;}
function StandardHome(){
 const {mockData,demoState,trainingStep,liveData,liveLoadingSources,navigate,hasGpsLocation,isLiveLoading,gpsLoading,liveError,refreshLiveData,community,communityError}=useAppContext();
 const {voiceGuide,a11y}=useDisplayPreferences();
 const check=useAlertCheck();
 const voiceExtras=useVoiceExtras(check);
 const [locationPicker,setLocationPicker]=useState(false),[locationGuide,setLocationGuide]=useState(false);
 const risk=mockData.aiAnalysis,synthetic=trainingStep!==null||demoState!=='평상시';
 const disclosure=homeDisclosure({risk,snapshot:liveData,loading:isLiveLoading,pending:liveLoadingSources,synthetic,offline:!navigator.onLine});
 const observationOptions={observedAt:liveData?.weather.observedAt,now:Date.now(),synthetic,pending:!synthetic&&liveLoadingSources.weather,offline:!navigator.onLine};
 const initialLoading=!synthetic&&isLiveLoading&&!liveData;
 const locationLabel=queryLocationLabel(mockData.userLocation,hasGpsLocation&&!synthetic);
 // 12-07 관제 담당자가 올린 단계(올리기만·3시간). 시연·훈련 중에는 쓰지 않는다.
 const operator=!synthetic?overrideFor(community,mockData.userLocation):null;
 const light=displayLevel(combinedLight(risk,check),operator),elevated=light==='위험'||light==='경계';
 // 11-22: 단계별 진동은 음성과 따로(같은 지역·같은 단계에서는 한 번만). 시연·훈련 중에는 울리지 않는다.
 useLevelVibration(a11y.on&&a11y.vibrate&&!synthetic,`${mockData.userLocation.lat},${mockData.userLocation.lng}`,light);
 return <div className="mobile-screen home-screen home-v2 home-compact home-release">
  <section className="home-topbar" aria-label="조회 위치"><button className="home-location-button" onClick={()=>setLocationPicker(true)} aria-label={hasGpsLocation&&!synthetic?'조회 위치 변경 · 현재 위치 사용 중':'조회 위치 변경'}>{hasGpsLocation&&!synthetic&&<span className="home-brand-line"><span className="location-kind">현재 위치</span></span>}<span className="home-address"><Pictogram name="home" size={28}/>{locationLabel}<ChevronDown size={16}/></span></button><div className="home-header-actions"><CurrentRegionButton busy={gpsLoading} confirmed={hasGpsLocation&&!synthetic} onClick={()=>setLocationGuide(true)}/><button aria-label="현재 조회 위치 새로고침" disabled={isLiveLoading||synthetic} onClick={()=>void refreshLiveData()}><RefreshCw size={18} className={isLiveLoading?'animate-spin':''}/>새로고침</button></div></section>
  <main className="home-content"><h1 className="sr-only">내 지역 홈</h1>
   {synthetic&&<p className="home-demo-notice">{demoState.startsWith('과거 사건')?`${demoState} 재현 · ${mockData.lastUpdated} · 지금 경보가 아닙니다. (더보기에서 실데이터로 돌아가기)`:'합성 시연 · 실제 경보가 아닙니다.'}</p>}
   {liveError&&!synthetic&&<p role="alert" className="inline-warning">{liveError}</p>}
   {initialLoading?<Skeleton lines={2} label="위험 판단 자료를 불러오는 중"/>:<CurrentSituation risk={risk} disclosure={disclosure} check={check} operator={operator}/>}
   {!initialLoading&&elevated&&<Emergency119 className="home-119" smsFirst={a11y.on&&a11y.hearing}/>}
   {voiceGuide && !initialLoading && <div className="standard-speech"><SeniorSpeechButton auto parts={seniorSpeechScript(light,locationLabel,{synthetic,offline:observationOptions.offline,...voiceExtras})}/></div>}
   <HomeObservations compact/>
   <button className="home-facility-bar" onClick={()=>navigate('shelter')}><Pictogram name="shelter" size={28}/><span><strong>대피시설 확인</strong></span><span aria-hidden="true">›</span></button>
   <div className="home-secondary-actions"><button className="home-map-action" onClick={()=>navigate('map')}><Pictogram name="map" size={23}/>주변 지도</button><button className="home-report-action" onClick={()=>navigate('report')}><MessageSquareWarning size={23}/>위험 제보</button></div>
   {!synthetic&&communityError&&<p className="community-notice">{communityError}</p>}
   <OfficialAlertNotice compact/>
  </main>
  {locationPicker&&<LocationPicker onClose={()=>setLocationPicker(false)}/>}
  {locationGuide&&<LocationIntroduction force start="gps" onDone={()=>setLocationGuide(false)}/>}
 </div>;
}
