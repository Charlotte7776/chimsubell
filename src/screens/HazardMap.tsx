import React,{useEffect,useState} from 'react';
import {useAppContext} from '../AppContext';
import {MapPanel} from '../components/MapPanel';
import {useOfficialAlertFeed} from '../components/OfficialAlertFeed';
import {Navigation,MapPin,ChevronLeft,ChevronRight} from 'lucide-react';
import {HazardCardView} from '../components/HazardBriefCard';
import {hazardCards} from '../domain/hazardCard';
import {mapDataStatus} from '../domain/mapDataStatus';
import {mapPositionLabel} from '../domain/mapPresentation';
import {nonWeatherClosure} from '../domain/risk';
import {LocationIntroduction} from '../components/LocationIntroduction';
import {CurrentRegionButton} from '../components/CurrentRegionButton';
import {queryLocationLabel} from '../components/queryLocationLabel';

export function HazardMap({simple=false}:{simple?:boolean}){
 const {mockData,navigate,gpsLoading,hasGpsLocation,demoState,trainingStep,liveData,liveLoadingSources,selectedShelter}=useAppContext();
  const alertFeed=useOfficialAlertFeed();
 const [layer,setLayer]=useState<'all'|'hazards'|'shelters'>('all'),[region,setRegion]=useState(false),[index,setIndex]=useState(0);
 const [focus,setFocus]=useState<{lat:number;lng:number}|null>(null);
 const [selectedId,setSelectedId]=useState<string|null>(null);
 useEffect(()=>{setFocus(null);setIndex(0);setSelectedId(null);},[mockData.userLocation.lat,mockData.userLocation.lng]);
 const [statusClock,setStatusClock]=useState(Date.now);
 useEffect(()=>{const update=()=>setStatusClock(Date.now()),timer=window.setInterval(update,30_000);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.clearInterval(timer);window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
 const synthetic=trainingStep!==null||demoState!=='평상시',gps=hasGpsLocation&&!synthetic;
 const status=mapDataStatus(liveData,{now:statusClock,pending:liveLoadingSources,offline:typeof navigator!=='undefined'&&!navigator.onLine,synthetic,showHazards:layer!=='shelters'});
 // 11-24 카드 다양화: 위험정보 + 재난문자 속 장소를 한 목록으로. 담당자 확인 → 통행 금지 → 일부 통제 → 주의 → 침수 무관 순(hazardCards).
 // 11-24 검토: 새 위험정보가 들어와 순서가 바뀌면 보던 카드가 다른 카드로 바뀌었다 → 고른 카드 id를 기억한다.
 const cards=hazardCards(mockData.riskZones,alertFeed.pins,{synthetic,now:statusClock}),pickedIndex=selectedId?cards.findIndex(c=>c.id===selectedId):-1,shownIndex=pickedIndex>=0?pickedIndex:Math.min(index,Math.max(0,cards.length-1)),shown=cards[shownIndex];
 const shownZone=shown?mockData.riskZones.find(z=>z.id===shown.id):undefined;
 // 11-20 담당자가 확인한 위험 구간이 생기면 첫 카드로 보이고 지도도 바로 그곳으로 옮긴다(정렬상 맨 앞).
 const confirmed=cards.find(c=>c.source==='operator');
 useEffect(()=>{if(confirmed){setIndex(0);setSelectedId(confirmed.id);setFocus({lat:confirmed.lat,lng:confirmed.lng});}},[confirmed?.id]);// eslint-disable-line react-hooks/exhaustive-deps
 function next(n:number){const i=Math.max(0,Math.min(cards.length-1,shownIndex+n));setIndex(i);setSelectedId(cards[i]?.id??null);setFocus(cards[i]?{lat:cards[i].lat,lng:cards[i].lng}:null);}
 return <main className={'map-at-glance'+(simple?' senior-simple senior-map':'')}>
  <section className="glance-map-header" aria-label="지도 위치"><div><h1>{simple?'우리 동네 지도':'주변 위험지도'}</h1><p>{queryLocationLabel(mockData.userLocation,gps)}</p><small>{gps?'GPS로 확인한 현재 위치':'조회 위치 · 내 위치 아님'}</small></div><CurrentRegionButton busy={gpsLoading} confirmed={gps} onClick={()=>{setFocus(null);setRegion(true);}}/></section>
  <div className="glance-map-layers" role="group" aria-label="지도 표시 항목">
   {([['all','주변 전체'],['hazards','위험구간'],['shelters','대피시설']] as const).map(([id,label])=><button type="button" key={id} data-layer={id} aria-pressed={layer===id} onClick={()=>setLayer(id)}>{label}</button>)}
  </div>
  <div className="glance-map-canvas"><MapPanel fitNearby showHazards={layer!=='shelters'} showShelters={layer!=='hazards'} showDataNotice={false} focus={focus} referencePins={layer!=='shelters'?alertFeed.pins:[]}/></div>
  <p className="glance-map-legend" aria-label="지도 범례"><span><i className="legend-location"/>{mapPositionLabel(gps,synthetic)}</span><span><i className="legend-hazard"/>위험구간</span><span><i className="legend-shelter"/>대피시설</span></p>
  <div className="glance-map-status" role="note"><strong>{status.title}</strong><span>표시가 없어도 안전을 뜻하지 않아요.</span></div>
  {layer==='shelters'?<section className="glance-place-info"><strong>{selectedShelter?.name||'지도에서 시설을 선택하세요'}</strong><p>개방·빈자리·출입구 별도 확인</p></section>:<section className={'glance-hazard-info '+(shown?'has-hazard':'')+(shown?.severity==='info'?' works-hazard':'')} data-severity={shown?.severity} data-source={shown?.source} aria-label="주변 위험정보 목록">
   {shown?<><HazardCardView card={shown}/>{cards.length>1&&<div className="glance-pager"><button aria-label="이전 위험정보" disabled={shownIndex===0} onClick={()=>next(-1)}><ChevronLeft size={22}/></button><span>{shownIndex+1}/{cards.length}</span><button aria-label="다음 위험정보" disabled={shownIndex>=cards.length-1} onClick={()=>next(1)}><ChevronRight size={22}/></button></div>}</>:<p>수신된 위험정보 없음 · 현재 상태 미확인</p>}
  </section>}
  <div className="glance-map-actions"><button className="glance-shelter-button" onClick={()=>navigate('shelter')}><MapPin size={21}/>대피시설 확인</button><button className="secondary-button" onClick={()=>navigate('route')}><Navigation size={21}/>가는 길 확인</button></div>
  <details className="glance-map-details"><summary>자료 상태 자세히</summary><p>{status.detail}</p>{shown&&<p>{shownZone?.source||(shown.source==='alert'?'행정안전부 긴급재난문자 · AI 장소 해석(참고)':synthetic?'합성 시연':'출처 미확인')}{shownZone?.approximate?' · 정확한 범위 미확인':''}</p>}<p>현장 통제·공식 대피 안내가 우선입니다.</p></details>
  {region&&<LocationIntroduction force start="gps" onDone={()=>setRegion(false)}/>}
 </main>;
}
