import React,{useEffect,useRef,useState} from 'react';
import {MapPin,RefreshCw} from 'lucide-react';
import {loadMaps} from '../services/mapLoader';
import {FLOOD_OVERLAY_SOURCE,floodPinBadge} from '../domain/floodOverlay';
import {declutterOffsets} from '../domain/labelDeclutter';
import {FloodOverlayToggle,countInZone,floodPointKey,useFloodHits,useFloodOverlay} from '../components/FloodOverlayLayer';
export type ControlPin={id:string;name:string;lat:number;lng:number;kind:'danger'|'facility'|'query'};
/* 11-19 묶음 분석 원: "제보 몰린 곳". */
export type ControlCircle={id:string;lat:number;lng:number;radiusM:number;label:string;confirmed?:boolean};
function declutterLabels(labels:HTMLElement[]){
 labels.forEach(l=>{l.style.transform='';});
 const dy=declutterOffsets(labels.map(l=>{const r=l.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};}));
 labels.forEach((l,i)=>{if(dy[i])l.style.transform=`translateY(${Math.round(dy[i])}px)`;});
}
const usablePin=(p:ControlPin)=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=32&&p.lat<=39&&p.lng>=124&&p.lng<=132;
export function ControlMap({pins,synthetic=false,circles=[],floodLayer=true}:{pins:ControlPin[];synthetic?:boolean;circles?:ControlCircle[];floodLayer?:boolean}){
 const host=useRef<HTMLDivElement>(null),map=useRef<any>(null),sdk=useRef<any>(null),fit=useRef(()=>{}),fitted=useRef<{pins?:ControlPin[];circles?:ControlCircle[]}>({});
 const [ready,setReady]=useState(false),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 // 11-23 침수 예상 구역(홍수위험지도 100년 빈도) 겹치기 + 시설·사건 '구역 안' 표시. 조회 지점(query)은 제외.
 const [showFlood,setShowFlood]=useState(floodLayer);
 const floodState=useFloodOverlay(ready,sdk,map,host,floodLayer&&showFlood);
 const floodHits=useFloodHits(pins.filter(p=>p.kind!=='query'),floodLayer&&showFlood);
 useEffect(()=>{let active=true;let observer:ResizeObserver|undefined;setError(false);setReady(false);
  loadMaps().then(m=>{if(!active||!host.current)return;sdk.current=m;map.current=new m.Map(host.current,{center:new m.LatLng(36,128),level:7});map.current.addControl(new m.ZoomControl(),m.ControlPosition.RIGHT);observer=new ResizeObserver(()=>{map.current?.relayout();fit.current();});observer.observe(host.current);setReady(true);}).catch(()=>active&&setError(true));
  return()=>{active=false;observer?.disconnect();};
 },[retry]);
 useEffect(()=>{if(!ready)return;const m=sdk.current;const usable=pins.filter(usablePin);const labels:HTMLElement[]=[];
  const overlays:any[]=usable.map(p=>{const label=document.createElement('div');labels.push(label);label.className='control-map-pin '+p.kind;label.textContent=p.name;const badge=p.kind!=='query'?floodPinBadge(floodHits[floodPointKey(p)]):null;if(badge){label.classList.add('in-flood-zone');const b=document.createElement('small');b.className='flood-badge';b.textContent=badge;label.appendChild(b);}return new m.CustomOverlay({map:map.current,position:new m.LatLng(p.lat,p.lng),content:label,yAnchor:1.3,zIndex:3});});
  for(const c of circles){const pos=new m.LatLng(c.lat,c.lng);overlays.push(new m.Circle({map:map.current,center:pos,radius:c.radiusM,strokeWeight:2,strokeColor:c.confirmed?'#7a1f9e':'#8e44ad',strokeOpacity:.9,strokeStyle:c.confirmed?'solid':'dash',fillColor:'#9b59b6',fillOpacity:c.confirmed?.25:.15}));
   const label=document.createElement('div');labels.push(label);label.className='control-map-pin cluster'+(c.confirmed?' confirmed':'');label.textContent=c.label;overlays.push(new m.CustomOverlay({map:map.current,position:pos,content:label,yAnchor:2.2,zIndex:3}));}
  fit.current=()=>{if(!usable.length)return;const bounds=new m.LatLngBounds();usable.forEach(p=>bounds.extend(new m.LatLng(p.lat,p.lng)));circles.forEach(c=>bounds.extend(new m.LatLng(c.lat,c.lng)));if(usable.length===1){map.current.setCenter(new m.LatLng(usable[0].lat,usable[0].lng));map.current.setLevel(5);}else map.current.setBounds(bounds,65,75,65,75);};
  // 구역 표시가 늦게 도착해도 사용자가 옮긴 지도를 다시 맞추지 않는다.
  if(fitted.current.pins!==pins||fitted.current.circles!==circles){fitted.current={pins,circles};fit.current();}
  // 11-27 가까운 지점의 이름표가 서로 덮이지 않게, 겹치면 아래로 비켜 놓는다(지도를 움직일 때마다 다시 계산).
  const declutter=()=>declutterLabels(labels);const idle=()=>requestAnimationFrame(declutter);
  m.event?.addListener(map.current,'idle',idle);const first=setTimeout(declutter,400);
  return()=>{clearTimeout(first);m.event?.removeListener(map.current,'idle',idle);overlays.forEach(o=>o.setMap(null));};
 },[ready,pins,circles,floodHits]);
 return <div className="control-map"><div ref={host} className="control-map-host" aria-label={synthetic?'시연 대표 지점 지도':'등록 시설 위치 지도'}/>{!ready&&<div className="control-map-loading" role="status">{error?<><MapPin/><span>지도 연결 실패 · 목록은 계속 확인할 수 있습니다.</span><button onClick={()=>setRetry(v=>v+1)}>다시 연결</button></>:<><RefreshCw className="animate-spin"/>지도 연결 중</>}</div>}
  {ready&&floodLayer&&<FloodOverlayToggle on={showFlood} onToggle={()=>setShowFlood(v=>!v)} state={floodState} inZone={countInZone(floodHits)}/>}
  <small className="control-map-note">{/* 11-30 Codex UI 상의: 사례 화면에서 '가상 지점'이 당시 재난문자 장소까지 가상으로 읽혔다 → 색별 출처. */}{synthetic?'빨강: 당시 재난문자에 나온 장소 · 보라: 시연 제보 · 실제 침수 범위·길 안내 아님':'보관 원본 좌표 · 출입구·개방·접근 미확인'}{floodLayer&&showFlood?' · 파란 구역: '+FLOOD_OVERLAY_SOURCE+'(실제 자료, 구역 밖도 안전 보장 아님)':''}</small></div>;
}
