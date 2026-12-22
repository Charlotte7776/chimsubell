import React from 'react';
import {useAppContext} from '../AppContext';
import {routePresentation} from '../domain/routePresentation';

export function RouteCheckSummary(){
 const {liveRoute,routeExpired,selectedShelter}=useAppContext();
 return <div className="route-help-summary">
  <dl><div><dt>자동차</dt><dd>후보 경로와 받은 침수·통제 정보를 대조합니다.</dd></div>
  <div><dt>도보</dt><dd>TMAP 보행자 경로를 받은 통제·제보, 침수 예상 구역, 지하보도와 대조한 뒤 카카오맵 걷기로 연결합니다.</dd></div>
  <div><dt>지도선</dt><dd>초록 실선은 제공 경로, 황갈색 점선은 가상 시연입니다.</dd></div>
  <div><dt>출발 전</dt><dd>시설 개방·출입구와 현장 통제를 확인하세요. 외부 내비는 경로를 다시 계산합니다.</dd></div></dl>
  {liveRoute?<details><summary>마지막 자동차 검사 요약</summary><p>{selectedShelter?.name} · {routePresentation(liveRoute,routeExpired).title}</p><p>{liveRoute.demo?'합성 시연 · 실제 경로 아님':'출처: '+liveRoute.source}</p><p>{new Date(liveRoute.checkedAt).toLocaleTimeString('ko-KR')} 검사{routeExpired?' · 만료된 기록':''}</p>
   <p>후보 {liveRoute.candidates.length}개 · 제외 {liveRoute.candidates.filter(c=>c.status==='blocked').length}개</p>
   <ul>{liveRoute.safetyChecks?.map(c=><li key={c.id}>{c.label} — {routeExpired?'재확인 필요':c.status==='pass'?'수신 범위 대조 완료':c.status==='blocked'?'제외':'미확인'}</li>)}</ul>
   <p>비중첩은 안전 보장이 아닙니다. 미신고 침수·접근로는 미확인입니다.</p>
  </details>:<p>아직 자동차 검사 기록이 없습니다.</p>}
 </div>;
}
