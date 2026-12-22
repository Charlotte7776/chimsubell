import React from 'react';
import { Check, CircleHelp, Navigation, RefreshCw, ShieldAlert, X, ListChecks, Route, Info, BookOpen } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { displayNumber } from './RiskEvidence';
import { routePresentation } from '../domain/routePresentation';
import { FacilityEvidence } from './FacilityEvidence';
import { ExternalNavigation } from './ExternalNavigation';
import { ServiceGuide } from './ServiceGuide';
// 10-31 가족 이용자 의견: 결과 아래 세부 항목 5개(범위·과정·근거·시설·출처)는 일반 모드에서도 한 번 더 접어 둔다.
function RouteDetails({simple,children,open=false}:{simple:boolean;children:React.ReactNode;open?:boolean}){return <details open={open} className="fold-card route-details-fold"><summary><ListChecks size={21}/>자세한 검사 내용{!simple&&<span>범위·과정·근거·출처</span>}</summary><div className="fold-body">{children}</div></details>;}
export function RouteResult({allowNavigation=false,simple=false,view='full',onShowMap}:{allowNavigation?:boolean;simple?:boolean;view?:'full'|'summary'|'details';onShowMap?:()=>void}){
  const {liveRoute,routeLoading,routeError,loadVehicleRoute,routeExpired,navigate,selectedShelter,selectedShelterRecommendation}=useAppContext();
  const usable=liveRoute?.status==='candidate'&&!routeExpired;
  const presentation=liveRoute?routePresentation(liveRoute,routeExpired):null;
  return <div className={'route-result route-compact route-view-'+view}>
    {view!=='details'&&<>
    <div className="section-heading"><h3>경로 검사 결과</h3><span className="subtle-tag">자동차</span></div>
    {liveRoute?.demo&&<p className="route-demo-badge">합성 시연 · 실제 경로가 아닙니다.</p>}
    <p className="route-destination">{selectedShelter?.name??'대피시설을 선택해 주세요'}</p>
    {selectedShelter&&<p className="route-facility-note">개방·빈자리·출입구 별도 확인</p>}
    {!liveRoute&&!routeLoading&&!routeError&&<p className="muted-copy">대안 경로와 수신된 침수·통제 구간을 대조합니다.</p>}
    {routeError&&<p role="alert" className="inline-warning">{routeError}</p>}
    {liveRoute&&<div className={`route-verdict ${presentation!.tone}`} role="status">
      {usable?<Navigation size={21}/>:<ShieldAlert size={21}/>}
      <div><strong>{presentation!.title}</strong><p>{routeExpired?'검사 유효시간이 지났거나 최신 판단 자료를 확인할 수 없습니다. 자료 갱신 후 다시 검사해 주세요.':usable?'실제 통행 안전·시설 개방은 별도 확인하세요.':liveRoute.message}</p>{liveRoute.status==='blocked'&&<p>검사 범위의 후보가 제외된 결과입니다. 지역 전체의 통행 불가를 의미하지 않으며 공식 통제를 우선 확인하세요.</p>}</div>
    </div>}
    {usable&&liveRoute.detour&&<div className="route-detour-banner" role="status"><strong>↪ 위험 구간을 피해 돌아가는 길이에요</strong><span>피한 곳: {liveRoute.detour.avoided.join(', ')}{liveRoute.detour.extraMinutes?` · 약 ${liveRoute.detour.extraMinutes}분 더 걸려요`:''}</span></div>}
    {usable&&<div className="route-metrics"><strong>{liveRoute.durationMinutes}<small>분</small></strong><span>{displayNumber(liveRoute.distanceKm,2)} km</span>{!simple&&<span>검사 후보 {liveRoute.candidates.length}개 · 제외 {liveRoute.candidates.filter(c=>c.status==='blocked').length}개</span>}</div>}
    {allowNavigation&&usable&&<button className="primary-button route-open-map" onClick={()=>onShowMap?onShowMap():navigate('nav')}><Navigation size={22}/>{simple?'지도 안내 보기':'후보 경로 지도 보기'}</button>}
    {selectedShelter&&liveRoute&&<ExternalNavigation/>}
    <button className={liveRoute?'secondary-button route-recheck':'primary-button'} disabled={!selectedShelter||routeLoading} onClick={()=>void loadVehicleRoute()}>{routeLoading?<RefreshCw size={17} className="animate-spin"/>:<Navigation size={17}/>} {routeLoading?'위험구간 대조 중…':liveRoute?'경로 다시 검사':'경로 검사'}</button>
    {liveRoute&&<p className="route-checked-time">검사 시각 {new Date(liveRoute.checkedAt).toLocaleTimeString('ko-KR')}{liveRoute.demo?' · 합성 시연':''}{routeExpired?' · 이전 기록':''}</p>}
    </>}
    {view!=='summary'&&<RouteDetails simple={simple} open={view==='details'}>
    {liveRoute&&<details className="fold-card route-limit-fold"><summary><Info size={21}/>이번 검사 범위·제한</summary><p>{liveRoute.message}</p><p>수신된 위험정보와의 대조 결과입니다. 실제 통행 안전과 시설 개방을 보장하지 않습니다.</p>{liveRoute.limitations.map(t=><p key={t}>{t}</p>)}<p>검사 시각 {new Date(liveRoute.checkedAt).toLocaleTimeString('ko-KR')}{liveRoute.demo?' · 시연 데이터':''}</p></details>}
    {liveRoute?.safetyChecks&&<details className="fold-card route-check-fold"><summary><ListChecks size={21}/>검사 과정 <span>{liveRoute.safetyChecks.length}항목</span></summary><div className="fold-body safety-checks">{routeExpired&&<p className="muted-copy">아래는 이전 검사 기록이며 현재 통행 판단에 사용할 수 없습니다.</p>}{liveRoute.safetyChecks.map(check=><div key={check.id} className={`safety-check ${routeExpired?'unknown':check.status}`}>
      <span>{routeExpired?<CircleHelp size={14}/>:check.status==='pass'?<Check size={14}/>:check.status==='blocked'?<X size={14}/>:<CircleHelp size={14}/>}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div>
    </div>)}</div></details>}
    {liveRoute&&<details className="fold-card route-candidate-fold"><summary><Route size={21}/>후보별 검사 근거 <span>{liveRoute.candidates.length}개</span></summary><div className="fold-body candidate-list">{liveRoute.candidates.map((c,i)=><div key={c.id}>
      <span>후보 {i+1} · {displayNumber(c.distanceKm,2)} km</span><strong className={c.status==='blocked'?'text-danger':''}>{c.status==='blocked'?'제외':c.status==='unverified'?'좌표 검증 보류':routeExpired?'재검사 필요':liveRoute.status==='unverified'?'검증 보류':c.id===liveRoute.selectedId?'검토 후보':'비중첩'}</strong>
      {c.reasons.length>0&&<small>{c.reasons.join(' · ')}</small>}
      {!!c.inventoryMatches?.length&&<small>공식 지하차도 목록 근접(실제 선형 미확인): {c.inventoryMatches.map(i=>i.name+(i.quality==='length-conflict'?'[연장 불일치]':i.quality==='coincident-endpoints'?'[끝점 동일]':'')).join(' · ')}</small>}
      {!!c.segmentChecks?.length&&<details className="route-segment-details"><summary>도로 구간별 검사 {c.segmentChecks.length}건</summary><p>내부 검사 ID입니다. 비중첩은 수신 자료 범위의 결과이며 안전 인증이 아닙니다.</p>{c.segmentChecks.map(check=><p key={check.segmentId}><strong>{check.roadName||'이름 없는 도로'}</strong> · {check.status==='blocked'?'위험정보 중첩·제외':check.status==='unverified'?'자료 검증 보류':'수신 위험정보 비중첩'}<small>{check.scope==='access-connector'?'접근선 추정 검사 · 실제 도로 미확인':`좌표 ${check.pointCount}개 · 내부 ID ${check.segmentId}`}{check.hazardIds.length?` · 위험정보 ${check.hazardIds.join(', ')}`:''}{check.underpassByName?' · 지하차도 명칭 확인':''}</small></p>)}</details>}
    </div>)}</div></details>}
    {selectedShelter&&<details className="fold-card"><summary><Info size={21}/>시설 확인·검토 순위</summary><div className="fold-body"><FacilityEvidence shelter={selectedShelter}/>{selectedShelterRecommendation&&<div className="shelter-rationale"><span>{selectedShelterRecommendation.label==='1차 추천'?'우선 검토':selectedShelterRecommendation.label} · 내부 비교 {selectedShelterRecommendation.score}점</span><p>{selectedShelterRecommendation.reasons.slice(0,3).join(' · ')}</p><small>등록 시설의 검토 순위입니다. 경로 검사와 실제 개방 확인이 필요합니다.</small></div>}</div></details>}
    <details className="fold-card"><summary><BookOpen size={21}/>이용 가이드·자료 출처</summary><div className="fold-body"><ServiceGuide routeOnly/>
    {liveRoute?.inventoryEvidence&&<p className="muted-copy"><a href={liveRoute.inventoryEvidence.sourceUrl} target="_blank" rel="noreferrer">출처: 국토교통부 전국도로터널정보표준데이터</a> · 기준 {liveRoute.inventoryEvidence.referenceDate} · 공공누리 제1유형(출처표시). 거제 지하차도 {liveRoute.inventoryEvidence.listedUnderpasses}건의 등록 끝점 검토이며 전체 목록·실제 도로 선형은 미확인입니다.</p>}
    </div></details>
    </RouteDetails>}
  </div>;
}
