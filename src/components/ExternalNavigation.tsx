import React,{useEffect,useRef,useState} from 'react';
import {Navigation,ArrowLeft,CarFront,Map as MapIcon,ArrowUpRight} from 'lucide-react';
// 11-24 사용자 요청: 외부 내비 연결에 맞는 그림 — 자동차(내비)·지도 + '다른 앱으로 나감' 화살표. 상표 로고는 쓰지 않는다.
function HandoffIcon({kind,size=24}:{kind:'navi'|'map';size?:number}){const Base=kind==='navi'?CarFront:MapIcon;return <span className={'handoff-icon handoff-icon-'+kind} aria-hidden="true" style={{width:size+8,height:size+8}}><Base size={size}/><em><ArrowUpRight size={Math.round(size*.55)} strokeWidth={3}/></em></span>;}
import {useAppContext} from '../AppContext';
import {navigationHandoff,kakaoMapDestinationUrl} from '../domain/navigationHandoff';
import {loadKakaoNavigation,requestKakaoNavigation} from '../services/kakaoNavigation';

export function ExternalNavigation({beforeLeave=()=>{}}:{beforeLeave?:()=>void}){
 const {liveRoute,selectedShelter,routeExpired,demoState,trainingStep}=useAppContext();
 const synthetic=demoState!=='평상시'||trainingStep!==null||!!liveRoute?.demo;
 const usable=liveRoute?.status==='candidate'&&!routeExpired;
 const [open,setOpen]=useState(false),[ack,setAck]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[requested,setRequested]=useState(false),[attempt,setAttempt]=useState(0);
 const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null);
 const mobile=typeof navigator!=='undefined'&&/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
 const gate=navigationHandoff(liveRoute,selectedShelter,routeExpired,synthetic);
 useEffect(()=>{setAck(false);setRequested(false);setError('');},[liveRoute?.checkedAt,selectedShelter?.id,open]);
 useEffect(()=>{if(!open)return;const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.current?.showModal();cancel.current?.focus();return()=>{dialog.current?.close();if(previous?.isConnected)previous.focus();};},[open]);
 useEffect(()=>{if(!open||!mobile||!gate.allowed)return;let active=true;setReady(false);setError('');void loadKakaoNavigation().then(()=>{if(active)setReady(true);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[open,mobile,gate.allowed,attempt]);
 const validate=()=>{const latest=navigationHandoff(liveRoute,selectedShelter,routeExpired,synthetic);if(!latest.allowed||!ack){setError(latest.reason||'연결 전 안내를 확인해 주세요.');return null;}return latest.destination;};
 const launch=()=>{const destination=validate();if(!destination)return;try{beforeLeave();requestKakaoNavigation(destination);setRequested(true);}catch(e){setError(e instanceof Error?e.message:'외부 내비 연결을 확인해 주세요.');}};
 return <section className="external-navigation">
  <button className="primary-button" disabled={!selectedShelter||!liveRoute} onClick={()=>setOpen(true)}><HandoffIcon kind="navi"/>{synthetic?'외부 내비 연결 살펴보기':'외부 내비로 길 안내'}</button>
  <p>{synthetic?'시연에서는 연결 화면만 확인할 수 있어요.':usable?'회전·음성 안내는 전용 앱에서 제공해요.':'재검사 필요 · 연결 방법만 미리 볼 수 있어요.'}</p>
  {open&&<dialog ref={dialog} className="navigation-handoff-dialog" aria-labelledby="handoff-title" onCancel={e=>{e.preventDefault();setOpen(false);}}>
   <h2 id="handoff-title">{synthetic?'외부 내비 연결 미리보기':'전용 앱으로 이어갈까요?'}</h2>
   <p className="handoff-destination">{selectedShelter?.name}</p>
   <p className="handoff-warning"><strong>다른 경로가 나올 수 있어요.</strong><br/>외부 앱은 길을 다시 계산해요. 침수벨의 침수·통제 검사는 전달되지 않아요.</p>
   {synthetic?<p className="inline-warning">합성 시연에서는 실제 내비를 실행하지 않아요. 실제 자료로 경로를 검사한 뒤 사용할 수 있어요.</p>:<>
    {gate.allowed&&gate.destination.via?.length
     ?<p>목적지와 <strong>우회 지점 {gate.destination.via.length}곳</strong>을 카카오내비에 보내요. 침수벨의 현재 GPS는 넘기지 않아요. 카카오맵 링크에는 우회 지점이 빠져요.</p>
     :<p>목적지 이름·좌표만 카카오에 보내요. 침수벨의 현재 GPS와 검사한 경로는 넘기지 않아요.</p>}
    <label className="handoff-ack"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>시설 개방·출입구·접근 가능 여부를 확인했고, 외부 경로가 다를 수 있음을 이해했어요.</span></label>
   </>}
   {!gate.allowed&&!synthetic&&<p role="alert" className="inline-warning">{gate.reason}</p>}
   {error&&<p role="alert" className="inline-warning">{error}</p>}
   <button className="primary-button kakao-navi-launch" disabled={!gate.allowed||!ack||!mobile||!ready} onClick={launch}><HandoffIcon kind="navi" size={22}/>{synthetic?'시연 중 · 실제 실행 안 함':mobile&&!ready&&gate.allowed?error?'카카오내비 연결 불가':'내비 연결 준비 중…':'카카오내비 실행'}</button>
   {!mobile&&!synthetic&&<p className="handoff-device-note">카카오내비 실행은 휴대전화에서 가능해요. PC에서는 아래 카카오맵으로 목적지를 확인하세요.</p>}
   {gate.allowed&&ack?<a className="secondary-button kakao-map-launch" href={kakaoMapDestinationUrl(gate.destination)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={e=>{if(!validate()){e.preventDefault();return;}beforeLeave();setRequested(true);}}><HandoffIcon kind="map" size={22}/>카카오맵 길찾기 열기</a>:<button className="secondary-button" disabled><HandoffIcon kind="map" size={22}/>카카오맵 길찾기 열기</button>}
   {error&&mobile&&gate.allowed&&<button className="secondary-button" onClick={()=>setAttempt(n=>n+1)}>내비 연결 다시 준비</button>}
   {requested&&<p role="status">외부 앱에 연결을 요청했어요. 자동으로 열리지 않으면 앱 설치·브라우저 알림을 확인하세요. 돌아온 뒤에는 경로를 다시 검사하세요.</p>}
   <small>자동차 안내예요. 앱 미설치 시 설치 화면이 열릴 수 있어요. 현장 통제와 공식 대피 안내가 우선이에요.</small>
   <button ref={cancel} className="secondary-button" onClick={()=>setOpen(false)}><ArrowLeft size={22}/>침수벨 지도로 돌아가기</button>
  </dialog>}
 </section>;
}
