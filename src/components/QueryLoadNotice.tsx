import React,{useEffect,useState} from 'react';
import {useAppContext} from '../AppContext';
export function QueryLoadNotice(){
 const {liveLoadingSources,gpsLoading,demoState,trainingStep}=useAppContext();
 // 11-30 점검: 참고 자료인 레이더(최대 40초)·대피시설 목록까지 기다리느라 결과가 나온 화면에도 '늦어지고 있어요'가 남았다 → 판단에 쓰는 자료만.
 const coreLoading=!!(liveLoadingSources.location||liveLoadingSources.weather||liveLoadingSources.river||liveLoadingSources.traffic);
 const active=(coreLoading||gpsLoading)&&demoState==='평상시'&&trainingStep===null;
 const [slow,setSlow]=useState(false);
 useEffect(()=>{setSlow(false);if(!active)return;const timer=setTimeout(()=>setSlow(true),12000);return()=>clearTimeout(timer);},[active]);
 if(!active)return null;
 return <div className="query-load-notice" role="status" aria-live="polite" aria-busy="true"><span className="feedback-spinner" aria-hidden="true"/><span><strong>{gpsLoading?'현재 위치 확인 중':'선택 지역의 정보를 불러오는 중'}</strong><small>{slow?'수신이 늦어지고 있어요. 다른 화면도 이용할 수 있어요.':'잠시만 기다려 주세요.'}</small></span></div>;
}
