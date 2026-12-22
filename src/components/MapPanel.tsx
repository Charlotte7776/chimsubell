import React, { useEffect, useRef, useState } from 'react';
import { useAppContext } from '../AppContext';
import { MapPin, LocateFixed, RefreshCw } from 'lucide-react';
import {hazardFootprint} from '../domain/routing';
import {nonWeatherClosure} from '../domain/risk';
import {loadMaps} from '../services/mapLoader';
import {mapDataStatus} from '../domain/mapDataStatus';
import {MapDataNotice} from './MapDataNotice';
import './MapDataNotice.css';
import {routeMapPresentation} from '../domain/citizenPresentation';
import {mapPositionLabel} from '../domain/mapPresentation';
import {floodPinBadge} from '../domain/floodOverlay';
import {FloodOverlayToggle,countInZone,floodPointKey,useFloodHits,useFloodOverlay} from './FloodOverlayLayer';
export {loadMaps} from '../services/mapLoader';
interface MapPanelProps { children?:React.ReactNode; showRoute?:boolean; showHazards?:boolean; showShelters?:boolean; showDataNotice?:boolean; simpleNotice?:boolean; fitNearby?:boolean; onlySelectedShelter?:boolean; routeFocus?:boolean; focus?:{lat:number;lng:number}|null; referencePins?:ReadonlyArray<{name:string;action:string;quote:string;lat:number;lng:number;matched?:string}>; /** 11-23 관제 화면만: 침수 예상 구역 겹치기. 시민 지도는 켜지 않는다. */ floodLayer?:boolean; }
export function MapPanel({children,showRoute=false,showHazards=true,showShelters=true,showDataNotice=true,simpleNotice=false,fitNearby=false,onlySelectedShelter=false,routeFocus=false,focus,referencePins=[],floodLayer=false}:MapPanelProps){
  const {mockData,liveRoute,routeExpired,demoState,trainingStep,liveData,liveLoadingSources,selectedShelter,selectShelter,hasGpsLocation}=useAppContext();
  const [statusClock,setStatusClock]=useState(Date.now);
  useEffect(()=>{
    const update=()=>setStatusClock(Date.now()),timer=window.setInterval(update,30_000);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return()=>{window.clearInterval(timer);window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  const mapStatus=mapDataStatus(liveData,{now:statusClock,pending:liveLoadingSources,
    offline:typeof navigator!=='undefined'&&!navigator.onLine,synthetic:trainingStep!==null||demoState!=='평상시',showHazards});
  const element=useRef<HTMLDivElement>(null),mapRef=useRef<any>(null),mapsRef=useRef<any>(null);
  const boundsRef=useRef<any>(null);
  const shelterPins=useRef(new Map<string,{element:HTMLElement;name:string;index:number}>());
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  const routeStyle=routeMapPresentation(liveRoute,routeExpired);
  const [showFlood,setShowFlood]=useState(true);
  const floodState=useFloodOverlay(ready,mapsRef,mapRef,element,floodLayer&&showFlood);
  const floodHits=useFloodHits(showShelters?mockData.shelters:[],floodLayer&&showFlood);
  const initial=useRef(mockData.userLocation);
  useEffect(()=>{
    let active=true;let observer:ResizeObserver|undefined;
    setError('');
    loadMaps().then(maps=>{
      if(!active||!element.current)return;
      mapsRef.current=maps;
      const pt=initial.current;
      mapRef.current=new maps.Map(element.current,{center:new maps.LatLng(pt.lat||34.8806,pt.lng||128.6211),level:5});
      observer=new ResizeObserver(()=>{
        const map=mapRef.current;if(!map)return;
        const center=map.getCenter();map.relayout();
        if(boundsRef.current)map.setBounds(boundsRef.current,55,50,55,50);else map.setCenter(center);
      });observer.observe(element.current);
      setReady(true);
    }).catch(()=>{if(active)setError('지도를 표시하지 못했습니다. 연결·설정을 확인한 뒤 다시 시도해 주세요.');});
    return()=>{active=false;observer?.disconnect();mapRef.current=null;};
  },[retry]);
  useEffect(()=>{
    if(!ready||!mapRef.current)return;
    const {lat,lng}=focus??mockData.userLocation;
    if(lat&&lng)mapRef.current.panTo(new mapsRef.current.LatLng(lat,lng));
  },[ready,focus?.lat,focus?.lng,mockData.userLocation.lat,mockData.userLocation.lng]);
  useEffect(()=>{
    if(!ready||!mapRef.current||!fitNearby||focus)return;
    const center=mockData.userLocation,maps=mapsRef.current;
    const points=[...(showHazards?mockData.riskZones:[]),...(showShelters?mockData.shelters:[])]
      .filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat-center.lat)<.08&&Math.abs(p.lng-center.lng)<.08);
    const bounds=new maps.LatLngBounds();bounds.extend(new maps.LatLng(center.lat,center.lng));
    points.forEach(p=>bounds.extend(new maps.LatLng(p.lat,p.lng)));
    if(points.length){boundsRef.current=bounds;mapRef.current.setBounds(bounds,30,30,30,30);}
  },[ready,fitNearby,focus,showHazards,showShelters,mockData.userLocation,mockData.riskZones,mockData.shelters]);
  useEffect(()=>{
    if(!ready||!mapRef.current)return;
    const maps=mapsRef.current,map=mapRef.current,overlays:any[]=[];
    const pins=new Map<string,{element:HTMLElement;name:string;index:number}>();shelterPins.current=pins;
    const position=(p:{lat:number;lng:number})=>new maps.LatLng(p.lat,p.lng);
    const marker=(p:{lat:number;lng:number},text:string,kind:string,action?:()=>void,display?:string,z?:number)=>{
      const el=document.createElement(action?'button':'div');
      el.className='map-pin '+kind;el.textContent=display??text;el.title=text;
      if(action){el.setAttribute('type','button');el.setAttribute('aria-label',text);el.onclick=action;}
      // 11-25 사용자 지적: '조회 위치' 이름표가 바로 옆 위험구간(궁평2지하차도) 이름표를 가렸다 → 조회 위치는 점 아래쪽에 단다(다른 이름표는 위쪽).
      const overlay=new maps.CustomOverlay({position:position(p),content:el,yAnchor:kind==='user-pin'?-0.2:1.1,zIndex:z??(kind==='user-pin'?5:3)});
      overlay.setMap(map);overlays.push(overlay);
      if(kind==='user-pin'){const dot=document.createElement('span');dot.className='map-user-dot';dot.setAttribute('aria-hidden','true');
        const d=new maps.CustomOverlay({position:position(p),content:dot,xAnchor:.5,yAnchor:.5,zIndex:5});d.setMap(map);overlays.push(d);}
      return el;
    };
    if(mockData.userLocation.lat&&!(routeFocus&&routeStyle.drawable))marker(mockData.userLocation,mapPositionLabel(hasGpsLocation,trainingStep!==null||demoState!=='평상시'),'user-pin');
    if(routeFocus&&(!showRoute||!routeStyle.drawable)&&selectedShelter)marker(selectedShelter,'선택 시설','shelter-pin');
    if(showShelters)mockData.shelters.filter(s=>!onlySelectedShelter||s.id===selectedShelter?.id).forEach((s,i)=>{const el=marker(s,`${i+1}  ${s.name}`,'shelter-pin',()=>selectShelter(s.id),String(i+1));pins.set(s.id,{element:el,name:s.name,index:i+1});});
    if(showHazards)mockData.riskZones.forEach(z=>{
      // 11-24 사용자 지적: 공사·행사·집회 통제가 빨간 '위험구간'으로 보였다 → 회색 '공사·행사 통제'로(지도·경로에는 그대로 둔다).
      const works=nonWeatherClosure(z),stroke=works?'#7b8794':'#df4b48',fill=works?'#a7b1bb':'#ef6961';
      try {
        const geometry=hazardFootprint(z),latLng=(p:number[])=>position({lng:p[0],lat:p[1]});
        if(geometry.type==='Polygon'||geometry.type==='MultiPolygon'){
          const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
          polygons.forEach(rings=>overlays.push(new maps.Polygon({map,path:rings.map(ring=>ring.map(latLng)),strokeWeight:2,strokeColor:stroke,fillColor:fill,fillOpacity:.2})));
        }else if(geometry.type==='LineString'||geometry.type==='MultiLineString'){
          const lines=geometry.type==='LineString'?[geometry.coordinates]:geometry.coordinates;
          lines.forEach(line=>overlays.push(new maps.Polyline({map,path:line.map(latLng),strokeWeight:7,strokeColor:stroke})));
        }else overlays.push(new maps.Circle({map,center:position(z),radius:(z.radius??100)+30,strokeWeight:2,strokeColor:stroke,fillColor:fill,fillOpacity:.2}));
      }catch { /* Do not draw an invented radius when the supplied footprint is invalid. */ }
      // 11-25 사용자 지적: 오송 '궁평2지하차도'가 '미호강 임시제방(대략 위치)' 이름표에 가려졌다 → 위치가 정확한 위험구간 이름표를 대략 위치보다 위에 그린다.
      marker(z,works?`침수 무관 통제 · ${z.name}`:z.name,works?'hazard-pin works-pin':'hazard-pin',undefined,undefined,(z as {approximate?:boolean}).approximate?2:4);
    });
    return()=>{overlays.forEach(o=>o.setMap(null));if(shelterPins.current===pins)shelterPins.current.clear();};
  },[ready,mockData.userLocation,mockData.shelters,mockData.riskZones,showHazards,showShelters,selectShelter,hasGpsLocation,trainingStep,demoState,onlySelectedShelter,onlySelectedShelter||routeFocus?selectedShelter?.id:null,routeFocus,routeStyle.drawable,showRoute]);
  // 11-11 AI 재난문자 해석 참고 핀. 위험구간(riskZones)·경로 검사와 분리된 별도 층이며, 공식 원문이 우선이다.
  const referenceKey=referencePins.map(p=>p.name+p.lat+p.lng).join('|');
  useEffect(()=>{
    if(!ready||!mapRef.current||!referencePins.length)return;
    const maps=mapsRef.current,map=mapRef.current,overlays:any[]=[];
    referencePins.forEach(p=>{const el=document.createElement('div');el.className='map-pin reference-pin'+(p.action==='대피'?' evac':p.action==='범람·침수'?' flood':'');
      el.textContent=p.name;el.title='재난문자 AI 해석(참고) · '+p.action+' · 원문: '+p.quote+(p.matched?' · 지도 검색: '+p.matched:'');
      const overlay=new maps.CustomOverlay({position:new maps.LatLng(p.lat,p.lng),content:el,yAnchor:1.1,zIndex:2});overlay.setMap(map);overlays.push(overlay);});
    return()=>overlays.forEach(o=>o.setMap(null));
  },[ready,referenceKey]);
  // Selection changes only presentation. Keep existing overlay nodes and keyboard focus.
  useEffect(()=>{
    for(const [id,pin]of shelterPins.current){const selected=id===selectedShelter?.id;pin.element.classList.toggle('selected-pin',selected);pin.element.setAttribute('aria-pressed',String(selected));pin.element.textContent=selected?`${pin.index}  ${pin.name}`:String(pin.index);
      // 11-23 관제 화면: 침수 예상 구역 안 시설은 파란 테두리 + 설명
      const s=mockData.shelters.find(x=>x.id===id),badge=s?floodPinBadge(floodHits[floodPointKey(s)]):null;pin.element.classList.toggle('in-flood-zone',!!badge);pin.element.title=pin.name+(badge?' · '+badge:'');}
  },[ready,showHazards,showShelters,mockData.userLocation,mockData.shelters,selectedShelter?.id,floodHits]);
  useEffect(()=>{
    if(!ready||!mapRef.current)return;
    const maps=mapsRef.current,map=mapRef.current,overlays:any[]=[];
    const position=(p:{lat:number;lng:number})=>new maps.LatLng(p.lat,p.lng);
    if(showRoute)boundsRef.current=null;
    if(showRoute&&liveRoute&&routeStyle.drawable){
      if(!liveRoute.demo)overlays.push(new maps.Polyline({map,path:liveRoute.path.map(position),strokeWeight:10,strokeColor:'#ffffff',strokeOpacity:.9}));
      overlays.push(new maps.Polyline({map,path:liveRoute.path.map(position),strokeWeight:5,strokeColor:routeStyle.color,strokeStyle:routeStyle.strokeStyle,strokeOpacity:.95}));
      if(!showShelters){
        for(const [point,label] of [[liveRoute.path[0],liveRoute.demo?'가상 출발':'출발'],[liveRoute.path[liveRoute.path.length-1],liveRoute.demo?'가상 도착':'도착']] as const){
          const content=document.createElement('span');content.className='route-endpoint-pin '+(point===liveRoute.path[0]?'route-start':'route-finish');content.textContent=label;
          overlays.push(new maps.CustomOverlay({map,position:position(point),content,yAnchor:1.2,zIndex:5}));
        }
      }
      const bounds=new maps.LatLngBounds();liveRoute.path.forEach(p=>bounds.extend(position(p)));boundsRef.current=bounds;map.setBounds(bounds,routeFocus?85:55,45,50,45);
    }
    return()=>overlays.forEach(o=>o.setMap(null));
  },[ready,showRoute,showShelters,liveRoute,routeExpired,routeFocus]);
  return <div className={"map-panel"+(routeFocus?" route-map-focus":"")}>
    <div ref={element} className="map-canvas" role="region" aria-label="주변 위험구간과 대피시설 지도" />
    {(!ready||error)&&<div className="map-empty" role="status"><MapPin size={30}/><strong>{error||'주변 지도를 불러오고 있어요'}</strong>{error&&<button className="map-retry" aria-label="지도 다시 연결" onClick={()=>{setReady(false);setRetry(n=>n+1);}}><RefreshCw size={20} aria-hidden="true"/><span>다시 연결</span></button>}</div>}
    {demoState!=='평상시'&&<span className="map-demo-label">{demoState.startsWith('과거 사건')?`${demoState} · 당시 기록 재현`:'시연 지도 · 가상 위험정보'}</span>}
    {ready&&referencePins.length>0&&<span className="map-reference-label" role="note">주황 핀: 재난문자 AI 해석(참고) · 원문 우선</span>}
    {routeFocus&&<div className={"route-map-source "+(routeStyle.synthetic?"synthetic":"")} role="note"><strong>{showRoute?routeStyle.title:'선택 시설 위치'}</strong><span>{showRoute?routeStyle.detail:'도보 경로는 외부 카카오맵에서 확인하세요.'}</span></div>}
    {routeFocus&&showRoute&&ready&&routeStyle.drawable&&<button className="route-map-fit" onClick={()=>{if(boundsRef.current)mapRef.current.setBounds(boundsRef.current,85,45,50,45);}}>경로 전체 보기</button>}
    {ready&&floodLayer&&<FloodOverlayToggle on={showFlood} onToggle={()=>setShowFlood(v=>!v)} state={floodState} inZone={countInZone(floodHits)}/>}
    {showDataNotice&&<MapDataNotice status={mapStatus} simple={simpleNotice}/>}
    {ready&&<button className="map-recenter" aria-label="조회 위치로 지도 이동" onClick={()=>mapRef.current.panTo(new mapsRef.current.LatLng(mockData.userLocation.lat||34.8806,mockData.userLocation.lng||128.6211))}><LocateFixed size={20}/></button>}
    {children}
  </div>;
}
