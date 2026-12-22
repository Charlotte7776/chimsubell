import React,{useEffect,useState} from 'react';
import {ExternalLink,PersonStanding} from 'lucide-react';
import {useAppContext} from '../AppContext';
import {walkHandoff,kakaoMapWalkUrl,kakaoMapWalkFallbackUrl,kakaoMapDestinationUrl} from '../domain/navigationHandoff';

import {WalkRouteCheck} from './WalkRouteCheck';
// 도보 탭: 11-23부터 TMAP 보행자 경로로 침수·통제 검사를 먼저 하고, 실제 길 안내는 카카오맵 앱 도보 길찾기로 넘긴다.
// 카카오맵은 경로를 다시 계산하므로 검사한 경로와 다를 수 있다는 점을 숨기지 않는다.
export function WalkHandoff(){
 const {selectedShelter,demoState,trainingStep,liveRoute,navigate}=useAppContext();
 const synthetic=demoState!=='평상시'||trainingStep!==null||!!liveRoute?.demo;
 const gate=walkHandoff(selectedShelter,synthetic);
 const mobile=typeof navigator!=='undefined'&&/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
 const [ack,setAck]=useState(false),[requested,setRequested]=useState(false);
 useEffect(()=>{setAck(false);setRequested(false);},[selectedShelter?.id,synthetic]);
 const ready=gate.allowed&&ack;
 return <section className="walk-notice walk-handoff">
  <h3><PersonStanding size={22}/>카카오맵으로 걸어서 가기</h3>
  {selectedShelter&&<p className="handoff-destination">{selectedShelter.name}</p>}
  <WalkRouteCheck destination={gate.allowed?gate.destination:undefined} synthetic={synthetic}/>
  <p className="handoff-warning"><strong>카카오맵은 길을 다시 계산해요. 위 검사 경로와 다를 수 있으니 지하보도·하천변은 피하세요.</strong></p>
  {synthetic?<p className="inline-warning">{gate.reason}</p>:gate.allowed?<>
   <label className="handoff-ack"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>목적지 좌표를 카카오맵에 보내며, 개방·출입구·도보 안전은 별도 확인이 필요함을 이해했어요.</span></label>
  </>:<p role="alert" className="inline-warning">{gate.reason}</p>}
  {ready?<a className="primary-button kakao-map-launch" href={mobile?kakaoMapWalkUrl(gate.destination):kakaoMapDestinationUrl(gate.destination)} target={mobile?'_self':'_blank'} rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={()=>setRequested(true)}><ExternalLink size={22}/>{requested?'카카오맵 다시 열기':'카카오맵 도보 길찾기 열기'}</a>
   :<button className="primary-button" disabled><ExternalLink size={22}/>카카오맵 도보 길찾기 열기</button>}
  {!mobile&&gate.allowed&&<p className="handoff-device-note">도보 길찾기는 휴대전화의 카카오맵 앱에서 열려요. PC에서는 목적지 지도만 열립니다.</p>}
  {requested&&<div className="walk-launch-status" role="status"><strong>카카오맵 연결을 요청했어요</strong><p>열리지 않으면 이 링크를 Chrome에서 열고 다시 눌러 주세요. 카카오맵 앱 설치도 확인해 주세요.</p><small>앱 실행·걷기 모드 여부는 휴대폰 화면에서 확인해 주세요.</small></div>}
  {requested&&mobile&&gate.allowed&&ack&&<a className="secondary-button" href={kakaoMapWalkFallbackUrl(gate.destination)} referrerPolicy="no-referrer">열리지 않으면 모바일 연결로 다시 시도</a>}
  <details className="walk-help"><summary>걷기 모드 확인 방법</summary><ol><li>휴대폰에 카카오맵을 설치해 주세요.</li><li>위 확인란을 선택하고 길찾기 버튼을 누르세요.</li><li>카카오맵에서 ‘도보’와 목적지를 확인하세요. 출발지가 비어 있으면 ‘현위치’를 선택하세요.</li></ol><p>현재 위치는 카카오맵이 확인해요. 침수벨의 위치·자동차 검사 결과는 보내지 않아요. 지하차도·하천변·잠긴 길은 피하고 현장 통제를 따르세요.</p></details>
 </section>;
}
