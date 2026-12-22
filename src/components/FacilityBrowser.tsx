import React,{useState,useMemo,useEffect} from 'react';
import {Phone,Navigation,Map,ChevronLeft,ChevronRight} from 'lucide-react';
import {useAppContext} from '../AppContext';
import {FacilityPictogram} from './FacilityPictogram';
import {facilityStatusLabel} from '../domain/facilityPresentation';
import {FacilityEvidence} from './FacilityEvidence';
import {MapPanel} from './MapPanel';
import {FacilityDirections} from './FacilityDirections';
import {facilityLiveStatus} from '../domain/operations';
import {districtOffice,officeSearchUrl} from '../domain/facilityPresentation';
import {pickLine,SHELTER_PICK_POLICY} from '../domain/shelterPicks';
import {useShelterPicks} from './useShelterPicks';

export function FacilityBrowser({senior=false}:{senior?:boolean}){
 const {shelterRecommendations,demoState,trainingStep,selectShelter,mockData,hasGpsLocation,liveLoadingSources}=useAppContext();
 const [page,setPage]=useState(0),[map,setMap]=useState(false),[directions,setDirections]=useState(false);
 // 11-19 추천 순서: 빼기(폐쇄·마감·침수) → 뒤로(문자 속 통제 장소 500m·혼잡) → 앞으로(개방 확인) → 거리순. 맨 위 3곳이 추천.
 const ordered=useShelterPicks();
 const picks=ordered.filter(p=>p.rank!==null).slice(0,SHELTER_PICK_POLICY.picks);
 const datasetKey=ordered.map(r=>r.item.shelter.id).join('|');
 useEffect(()=>{setPage(0);setMap(false);setDirections(false);},[mockData.userLocation.lat,mockData.userLocation.lng,datasetKey]);
 const synthetic=demoState!=='평상시'||trainingStep!==null,index=Math.min(page,Math.max(0,ordered.length-1)),entry=ordered[index],item=entry?.item;
 const shelter=item?.shelter;
 // 11-12 개방·혼잡 표시: 재난문자 '대피소 개방' 자동 연결 또는 관제 입력. 근거 없으면 기존 '미확인' 문구.
 const live=!synthetic&&shelter?facilityLiveStatus(shelter.operationalEvidence):null,office=shelter?districtOffice(shelter):'';
 function change(n:number){setPage(Math.max(0,Math.min(ordered.length-1,index+n)));setMap(false);setDirections(false);}
 return <main className={"shelters-at-glance facility-browser "+(senior?"senior-simple senior-shelters":"mobile-screen standard-shelters")}>
  <header><h1>대피시설 확인</h1><p>{hasGpsLocation&&!synthetic?"현재 위치":"조회 위치"} 기준 추천 순 · 상태와 직선거리</p></header>
  {synthetic&&<p className="senior-demo-notice">합성 시연 시설 · 실제 대피 지시 아님</p>}
  {picks.length>0&&<div className="shelter-picks" role="group" aria-label="추천 대피시설 3곳">{picks.map((p,i)=><button key={p.item.shelter.id} aria-pressed={index===i} onClick={()=>{setPage(i);setMap(false);setDirections(false);}}><b>{p.rank}</b><span>{p.item.shelter.name}</span><small>{p.distanceKm===null?'—':p.distanceKm.toFixed(1)+'km'}</small></button>)}</div>}
  {item&&shelter?<>
   <nav className="glance-pager facility-pager" aria-label="대피시설 넘기기"><button aria-label="이전 대피시설" disabled={index===0} onClick={()=>change(-1)}><ChevronLeft/></button><strong>{index+1} / {ordered.length}곳</strong><button aria-label="다음 대피시설" disabled={index>=ordered.length-1} onClick={()=>change(1)}><ChevronRight/></button></nav>
   <article className="senior-facility-card glance-facility-card" key={shelter.id}>
    <p className={'shelter-pick-line'+(entry.excluded?' excluded':entry.rank?' picked':'')}>{pickLine(entry)}</p>
    <div className="facility-title"><FacilityPictogram name={shelter.name} size={42}/><h2>{shelter.name}</h2></div>
    {map?<div className="glance-facility-map"><MapPanel focus={shelter} showDataNotice={false} onlySelectedShelter/></div>:<div className="glance-facility-facts"><p>{shelter.address||'주소 미확인'}</p><p>{entry.distanceKm!==null?'직선거리 '+entry.distanceKm.toFixed(2)+'km · 도보거리 아님':'거리 미확인'}</p>{live?<p className="facility-live-status" data-tone={live.tone}><strong>{live.label}</strong><small>{live.via} {live.at} 기준 · 현재 보장 아님</small></p>:<p className="senior-facility-state">{synthetic?'시연 상태 · ':''}{facilityStatusLabel(shelter.status)}</p>}{live?.tone!=='full'&&live?.tone!=='closed'&&live?.tone!=='flooded'&&<p>{live?.tone==='open'||live?.tone==='busy'?'출입구·가는 길 안전은 미확인':'현재 빈자리·가는 길 안전은 미확인'}</p>}</div>}
    {!item.eligible&&<p className="senior-facility-notice">이 시설은 안내 보류입니다.</p>}
    {/* 11-19 어르신 화면은 버튼 하나("가는 길")만. 지도·전화는 일반 화면과 '시설 정보 더 보기'에서. */}
    <div className={"glance-facility-actions"+(senior?" senior-one-action":"")}>{!senior&&<button className="glance-map-button" aria-pressed={map} onClick={()=>{selectShelter(shelter.id);setMap(!map);}}><Map size={22}/>{map?'시설 정보':'지도 보기'}</button>}<button className="glance-shelter-button senior-go-route" disabled={!item.eligible} aria-label={shelter.name+' 가는 길 확인'} onClick={()=>{selectShelter(shelter.id);setDirections(true);}}><Navigation size={22}/>{item.eligible?(senior?'가는 길':'가는 길 확인'):'안내 보류'}</button></div>
    <details className="glance-facility-details"><summary>시설 정보 더 보기</summary><dl className="facility-short-details"><div><dt>주소</dt><dd>{shelter.address||'미제공'}</dd></div><div><dt>등록 수용인원</dt><dd>{shelter.capacityAvailable&&Number.isFinite(shelter.capacity)&&shelter.capacity!>0?shelter.capacity!.toLocaleString()+'명':'미제공'}</dd></div><div><dt>현재 상태</dt><dd>{live?`${live.label} (${live.via} ${live.at})`:'미확인'}</dd></div></dl><p>출발 전 시설 개방·출입구를 확인하세요.</p>{senior&&!synthetic&&shelter.phone&&<p><a href={'tel:'+shelter.phone}><Phone size={16}/> 시설 전화 {shelter.phone}</a></p>}<small>출처: {shelter.source||(synthetic?'합성 시연':'등록 시설 자료')}</small>{!synthetic&&shelter.operationalEvidence&&<FacilityEvidence shelter={shelter}/>}</details>
    {!senior&&!synthetic&&(shelter.phone?<a className="senior-call facility-phone-call" href={'tel:'+shelter.phone}><Phone size={22}/><span>시설에 전화로 확인<small>{shelter.phone}{shelter.phoneSource?' · '+shelter.phoneSource:''}</small></span></a>:office&&<a className="senior-call facility-office-call" href={officeSearchUrl(office)} target="_blank" rel="noopener noreferrer"><Phone size={22}/>{office} 전화번호 찾기</a>)}
   </article><p className="glance-facility-footnote">가는 길 확인에서 자동차·도보를 고르세요.<br/>현장 통제·공식 대피 안내가 우선이에요.</p>
  </>:<p role="status">{liveLoadingSources.shelters?"가까운 대피시설을 불러오는 중…":"시설 자료 미확인 · 공식 대피 안내를 확인하세요."}</p>}
  {directions&&shelter&&<FacilityDirections shelter={shelter} synthetic={synthetic} eligible={item?.eligible} onClose={()=>setDirections(false)}/>}
 </main>;
}
