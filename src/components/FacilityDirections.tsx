import React,{useEffect,useRef,useState} from 'react';
import {Car,PersonStanding,ExternalLink,X,RefreshCw} from 'lucide-react';
import type {Shelter} from '../types';
import {facilityDirections} from '../domain/facilityDirections';
import {kakaoMapWalkUrl,kakaoMapWalkFallbackUrl,kakaoMapDestinationUrl,navigationHandoff} from '../domain/navigationHandoff';
import {loadKakaoNavigation,requestKakaoNavigation} from '../services/kakaoNavigation';
import {WalkRouteCheck} from './WalkRouteCheck';
import {useAppContext} from '../AppContext';

export function FacilityDirections({shelter,synthetic,eligible=true,onClose}:{shelter:Shelter;synthetic:boolean;eligible?:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null);
 // 12-09 실측: 이 창의 '자동차로'는 목적지만 넘겨, 경로검사 탭에서 찾은 우회 경유지가 빠졌다.
 // → 이 창에서도 위험 구간 검사를 하고, 검사한 길이 우회면 경유지까지 카카오내비에 넘긴다.
 const {liveRoute,routeExpired,routeLoading,routeError,loadVehicleRoute,selectShelter,selectedShelter}=useAppContext();
 const [checkWanted,setCheckWanted]=useState(false);
 const routeForThis=!synthetic&&!!liveRoute&&!liveRoute.demo&&selectedShelter?.id===shelter.id;
 const handoff=routeForThis?navigationHandoff(liveRoute,shelter,routeExpired,synthetic):null;
 const via=handoff?.allowed?handoff.destination.via:undefined;
 const blockedHere=routeForThis&&!routeExpired&&liveRoute!.status!=='candidate';
 const checkedHere=routeForThis&&!routeExpired&&!!handoff?.allowed;
 useEffect(()=>{if(checkWanted&&selectedShelter?.id===shelter.id&&!routeLoading){setCheckWanted(false);void loadVehicleRoute();}},[checkWanted,selectedShelter?.id,shelter.id,routeLoading,loadVehicleRoute]);
 const startCheck=()=>{if(selectedShelter?.id!==shelter.id)selectShelter(shelter.id);setCheckWanted(true);};
 const [mode,setMode]=useState<'walk'|'car'|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[requested,setRequested]=useState(false),[attempt,setAttempt]=useState(0);
 const mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent),gate=facilityDirections(shelter,synthetic,eligible);
 useEffect(()=>{const before=document.activeElement as HTMLElement|null;dialog.current?.showModal();closeButton.current?.focus();return()=>{dialog.current?.close();if(before?.isConnected)before.focus();};},[]);
 useEffect(()=>{if(!gate.allowed||!mobile||mode!=='car')return;let active=true;setReady(false);setError('');loadKakaoNavigation().then(()=>{if(active)setReady(true);}).catch(()=>{if(active)setError('카카오내비 준비가 늦어지고 있어요. 다시 준비하거나 목적지 지도를 확인하세요.');});return()=>{active=false;};},[shelter.id,gate.allowed,mobile,mode,attempt]);
 const validateLink=(event:React.MouseEvent<HTMLAnchorElement>)=>{const latest=facilityDirections(shelter,synthetic,eligible);if(!latest.allowed||!gate.allowed||latest.destination.lat!==gate.destination.lat||latest.destination.lng!==gate.destination.lng){event.preventDefault();setError('목적지 정보가 바뀌었어요. 창을 닫고 시설을 다시 선택해 주세요.');return false;}return true;};
 const validate=()=>{const latest=facilityDirections(shelter,synthetic,eligible);if(!latest.allowed){setError(latest.reason);return null;}return latest.destination;};
 return <dialog ref={dialog} className="facility-directions-dialog" aria-labelledby="facility-direction-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2 id="facility-direction-title">어떻게 가실까요?</h2><button ref={closeButton} aria-label="길찾기 선택 닫기" onClick={onClose}><X/></button></header>
  <p className="destination-title">{shelter.name}</p><p className="destination-address">{shelter.address||'주소 미확인'}</p>
  <div className="direction-choices" role="group" aria-label="이동 방법 선택"><button aria-pressed={mode==='walk'} onClick={()=>{setMode('walk');setRequested(false);}}><PersonStanding size={32}/><strong>걸어서</strong><small>카카오맵</small></button><button aria-pressed={mode==='car'} onClick={()=>{setMode('car');setRequested(false);}}><Car size={32}/><strong>자동차로</strong><small>카카오내비</small></button></div>
  {/* 11-23 대피시설 목록의 '가는 길 → 걸어서'에서도 도보 경로 침수 검사를 먼저 보여 준다(기존엔 SafeRoute 화면에만 있었음) */}
  {mode==='walk'&&gate.allowed&&<WalkRouteCheck destination={gate.destination} synthetic={synthetic}/>}
  <p className="direction-caution">개방·빈자리·출입구를 확인하세요.<br/>{mode==='walk'?'카카오맵은 길을 다시 계산해요. 검사한 길과 다를 수 있으니 지하보도·하천변은 피하세요.':'외부 앱 경로의 침수·통제 여부는 미검증이에요.'}</p>
  {synthetic&&gate.allowed&&<p className="inline-warning">시연 상황이에요. 카카오에는 이 시설의 목적지만 실제로 넘겨요(가상 위험·검사 결과는 넘기지 않아요).</p>}
  {!gate.allowed&&<p role="alert" className="inline-warning">{gate.reason}</p>}
  {mode==='walk'&&(gate.allowed?<a className="direction-launch" href={mobile?kakaoMapWalkUrl(gate.destination):kakaoMapDestinationUrl(gate.destination)} target={mobile?'_self':'_blank'} rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={e=>{if(validateLink(e))setRequested(true);}}><ExternalLink size={20}/>{mobile?'카카오맵 도보 길찾기 열기':'PC에서 목적지 지도 확인'}</a>:<button className="direction-launch" disabled>시연 중 · 도보 연결 미리보기</button>)}
  {mode==='car'&&gate.allowed&&!synthetic&&<div className="direction-route-check" role="status">
   {routeLoading||checkWanted?<p><RefreshCw size={16} className="animate-spin"/> 위험 구간 대조 중…</p>
    :checkedHere?<p>{via?.length?<><strong>↪ 위험 구간을 피한 길이에요.</strong> 우회 지점 {via.length}곳을 카카오내비에 함께 넘겨요.</>:<><strong>검사한 길에 위험 구간이 없어요.</strong> 목적지를 넘겨요.</>}</p>
    :blockedHere?<p className="inline-warning">{handoff&&!handoff.allowed?handoff.reason:'위험 구간을 피하는 길을 찾지 못했어요. 다른 대피시설을 골라 주세요.'}</p>
    :<>{routeError&&selectedShelter?.id===shelter.id&&<p className="inline-warning">{routeError}</p>}<button type="button" className="secondary-button" disabled={!eligible} onClick={startCheck}><RefreshCw size={17}/> 위험 구간 검사하고 우회 길 받기</button><small>검사하지 않고 실행하면 목적지만 넘겨요.</small></>}
  </div>}
  {mode==='car'&&<><button className="direction-launch" disabled={!gate.allowed||!mobile||!ready||blockedHere||routeLoading||checkWanted} onClick={()=>{const d=validate();if(!d)return;const dest=checkedHere&&handoff?.allowed?handoff.destination:d;try{requestKakaoNavigation(dest);setRequested(true);}catch{setError('앱 연결을 확인하지 못했어요. 다시 시도해 주세요.');}}}>{gate.allowed&&mobile&&!ready?<RefreshCw size={20}/>:<Car size={20}/>} {!mobile?'휴대폰에서 카카오내비 실행':!ready?'내비 연결 준비 중…':'카카오내비 실행'}</button>{!mobile&&gate.allowed&&<a className="direction-fallback" href={kakaoMapDestinationUrl(gate.destination)} target="_blank" rel="noopener noreferrer">PC에서 목적지 지도 확인 ↗</a>}</>}
  {mode&&<small className="direction-share-note">{mode==='car'&&checkedHere&&via?.length?`목적지와 우회 지점 ${via.length}곳만 카카오내비에 전달해요. 내 GPS와 침수벨 검사 결과는 전달하지 않아요.`:'선택한 시설의 목적지만 카카오에 전달해요. 내 GPS와 침수벨 검사 결과는 전달하지 않아요.'}</small>}
  {mode==='walk'&&!mobile&&<small>걷기 모드는 휴대폰의 카카오맵에서 확인할 수 있어요.</small>}
  {error&&<p role="alert">{error}<button className="secondary-button" onClick={()=>setAttempt(n=>n+1)}>연결 다시 준비</button></p>}
  {requested&&<p role="status" className="direction-requested">앱 연결을 요청했어요. 목적지와 {mode==='walk'?'도보':'자동차'} 모드를 확인하세요.</p>}
  {requested&&mode==='walk'&&gate.allowed&&mobile&&<a className="direction-fallback" href={kakaoMapWalkFallbackUrl(gate.destination)} onClick={e=>{validateLink(e);}}>열리지 않으면 모바일 링크로 다시 시도 ↗</a>}
 </dialog>;
}
