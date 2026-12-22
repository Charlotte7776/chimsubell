import React,{useEffect,useState} from 'react';
import {useAppContext} from '../AppContext';
import {MapPanel} from '../components/MapPanel';
import {RouteResult} from '../components/RouteResult';
import {ArrowLeft,Car,PersonStanding,Map,Navigation} from 'lucide-react';
import {useDisplayPreferences} from '../DisplayPreferences';
import {WalkHandoff} from '../components/WalkHandoff';
import {ContentTabs} from '../components/ContentTabs';
export function SafeRoute(){
 const {navigate,selectedShelter,loadVehicleRoute,demoState}=useAppContext();
 const {seniorMode}=useDisplayPreferences();
 const [transport,setTransport]=useState<'car'|'walk'>('car'),[panel,setPanel]=useState('result');
 useEffect(()=>{if(transport==='car'&&selectedShelter)void loadVehicleRoute();},[transport,selectedShelter?.id,demoState,loadVehicleRoute]);
 return <div className="mobile-screen route-screen route-at-glance">
  <section className="mobile-heading" aria-label="화면 제목"><button aria-label="시설 목록으로" onClick={()=>navigate('shelter')}><ArrowLeft size={22}/></button><h1>{seniorMode?'가는 길 확인':'경로 검사'}</h1><button className="route-change-link" onClick={()=>navigate('shelter')}>시설 변경</button></section>
  <div className="route-sheet">
   <div className="transport-tabs" role="group" aria-label="이동 방법"><button aria-pressed={transport==='car'} className={transport==='car'?'active':''} onClick={()=>{setTransport('car');setPanel('result');}}><Car size={20}/>자동차</button><button aria-pressed={transport==='walk'} className={transport==='walk'?'active':''} onClick={()=>{setTransport('walk');setPanel('result');}}><PersonStanding size={20}/>도보</button></div>
   <ContentTabs label="경로 확인 화면" value={panel} onChange={setPanel} items={[
    {id:'result',label:transport==='car'?'검사 결과':'도보 연결',icon:<Navigation size={18}/>,content:panel==='result'?(transport==='walk'?<WalkHandoff/>:<RouteResult allowNavigation simple={seniorMode} view="summary" onShowMap={()=>setPanel('map')}/>):null},
    {id:'map',label:'경로 지도',icon:<Map size={18}/>,content:panel==='map'?<><div className="route-destination-mini">{selectedShelter?.name||'시설 선택 전 · 조회 위치 지도'}</div><div className="glance-route-map"><MapPanel showRoute={transport==='car'} showShelters={false} showDataNotice={false} focus={transport==='walk'?selectedShelter:null} routeFocus/></div><p className="glance-route-note">개방·출입구·실제 통행 안전 별도 확인</p></>:null},
   ]}/>
  </div>
 </div>;
}
