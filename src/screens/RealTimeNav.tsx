import React, { useEffect, useRef, useState } from 'react';
import { useAppContext } from '../AppContext';
import { MapPanel } from '../components/MapPanel';
import { ArrowLeft, RefreshCw, MapPin } from 'lucide-react';
import { displayNumber } from '../components/RiskEvidence';
import { distanceMeters, segmentDistance } from '../domain/routing';
import {gpsCoordinates} from '../domain/gpsLocation';
import {RouteSteps} from '../components/RouteSteps';
import {ExternalNavigation} from '../components/ExternalNavigation';
import {useDisplayPreferences} from '../DisplayPreferences';
export function RealTimeNav(){
  const {navigate,liveRoute,routeExpired,selectedShelter,refreshLiveData,loadVehicleRoute,demoState,routeLoading,requestLocationTracking}=useAppContext();
  const [position,setPosition]=useState<{lat:number;lng:number}|null>(null),[gpsError,setGpsError]=useState('');
  const lastRefresh=useRef(0);
  const [tracking,setTracking]=useState(false);
  const trackingRequest=useRef(0);
  const {seniorMode}=useDisplayPreferences();
  const stopTracking=()=>{trackingRequest.current++;setTracking(false);setPosition(null);};
  useEffect(()=>{
    const pause=()=>{if(document.visibilityState!=='visible'){trackingRequest.current++;setTracking(false);setPosition(null);}};
    document.addEventListener('visibilitychange',pause);
    return()=>{trackingRequest.current++;document.removeEventListener('visibilitychange',pause);};
  },[]);
  const startTracking=async()=>{
    const id=++trackingRequest.current;
    const approved=await requestLocationTracking();
    if(approved&&id===trackingRequest.current){setGpsError('');setTracking(true);}
  };
  const usable=liveRoute?.status==='candidate'&&!routeExpired;
  useEffect(()=>{
    if(!tracking||!usable||demoState!=='평상시'||!navigator.geolocation)return;
    let active=true;
    const watch=navigator.geolocation.watchPosition(p=>{
      if(!active)return;
      let next:{lat:number;lng:number};
      try{next=gpsCoordinates(p.coords);}catch{setGpsError('유효한 현재 위치를 확인하지 못했습니다.');return;}
      if(!Number.isFinite(p.coords.accuracy)||p.coords.accuracy>100){setGpsError('위치 오차가 커 경로 추적이 제한됩니다.');return;}
      setPosition(next);
      setGpsError('');
      const path=liveRoute.path;
      const away=Math.min(...path.slice(1).map((end,i)=>segmentDistance(next,path[i],end)))>100;
      if(Date.now()-lastRefresh.current>(away?30000:120000)){
        lastRefresh.current=Date.now();
        void refreshLiveData(next).then(()=>loadVehicleRoute());
      }
    },()=>{if(active)setGpsError('현재 위치를 갱신하지 못했습니다. 지도와 현장 표지판을 확인하세요.');},{enableHighAccuracy:true,timeout:15000,maximumAge:5000});
    return()=>{active=false;navigator.geolocation.clearWatch(watch);};
  },[tracking,usable,liveRoute,demoState,refreshLiveData,loadVehicleRoute]);
  return <div className="mobile-screen navigation-screen">
    <section className="mobile-heading" aria-label="화면 제목"><button aria-label="경로 화면으로" onClick={()=>navigate('route')}><ArrowLeft size={22}/></button><h1>{seniorMode?'지도 안내':'검사한 경로 지도'}</h1></section>
    <RouteSteps step={3}/>
    <div className="navigation-destination"><h2>{selectedShelter?.name??'대피시설 미선택'}</h2><p>자동차 경로 · 개방·빈자리·접근 상태 별도 확인</p></div>
    {liveRoute?.demo&&<p className="route-demo-badge">합성 시연 · 실제 경로가 아닙니다.</p>}
    {!usable&&<p role="alert" className="inline-warning">경로를 다시 검사해야 해요. 이전 경로로 이동하지 마세요.</p>}
    <div className="navigation-map"><MapPanel showRoute focus={position} simpleNotice={seniorMode} showShelters={false}/></div>
    <div className="navigation-details">
      <span className="eyebrow">{demoState==='평상시'?tracking?'동의한 위치 추적 사용 중':'위치 추적 꺼짐 · 조회 위치 기준':'시연용 가상 경로'}</span>
      {demoState==='평상시'&&<button className="secondary-button" disabled={!usable&&!tracking} onClick={()=>{if(tracking){trackingRequest.current++;setTracking(false);setPosition(null);}else void startTracking();}}>{tracking?'위치 추적 종료':'위치 확인 후 지도 따라가기'}</button>}
      <p>{usable?`검사 시점 예상 ${liveRoute.durationMinutes}분 · ${displayNumber(liveRoute.distanceKm,2)} km`:'현재 경로를 검증하지 못했습니다.'}</p>
      {position&&selectedShelter&&<p><MapPin size={14}/> 시설까지 직선거리 {displayNumber(distanceMeters(position,selectedShelter)/1000,2)} km</p>}
      {gpsError&&<p className="inline-warning">{gpsError}</p>}
      <ExternalNavigation beforeLeave={stopTracking}/>
      <details className="fold-card"><summary>지도 안내의 범위</summary><p>침수벨 안에서는 회전·차선 음성 안내는 제공하지 않습니다. 전용 앱으로 연결하면 그 앱의 길 안내를 이용할 수 있어요. 외부 앱은 경로를 다시 계산하며 침수벨의 침수·통제 검사를 적용하지 않아요.</p><p>현장 통제와 도로 표지판을 우선 확인하세요.</p></details>
      <button className="primary-button" disabled={routeLoading} onClick={()=>void loadVehicleRoute()}><RefreshCw size={17} className={routeLoading?'animate-spin':''}/>{routeLoading?'재검사 중':'최신 위험구간으로 재검사'}</button>
      <button className="secondary-button" onClick={()=>navigate('shelter')}>다른 시설 선택</button>
      <button className="secondary-button" onClick={()=>navigate('home')}>지도 안내 종료</button>
    </div>
  </div>;
}
