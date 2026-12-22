import React,{useEffect,useRef,useState} from 'react';
import type {DatedShelterAccessibility} from '../domain/shelterAccessibility';
import {ShelterAccessibilityReference} from './ShelterAccessibilityReference';
import {loadMaps} from '../services/mapLoader';
export type NationalFacilityCardItem={id:string;name:string;address:string;capacity:number|null;lat?:number;lng?:number;accessibilityReference?:DatedShelterAccessibility};
export function RegisteredFacilityMap({item}:{item:NationalFacilityCardItem}){
 const canvas=useRef<HTMLDivElement>(null),[error,setError]=useState(''),[ready,setReady]=useState(false);
 useEffect(()=>{let active=true,overlay:any,observer:ResizeObserver|undefined;
  setReady(false);setError('');
  if(!Number.isFinite(item.lat)||!Number.isFinite(item.lng)||item.lat!<32||item.lat!>39||item.lng!<124||item.lng!>132){setError('등록 좌표 미확인 · 위치를 추정하지 않습니다.');return;}
  void loadMaps().then(maps=>{
   if(!active||!canvas.current)return;const point=new maps.LatLng(item.lat,item.lng),map=new maps.Map(canvas.current,{center:point,level:4});
   const label=document.createElement('div');label.className='registered-point-label';label.textContent='과거 등록 위치 · 출입구 아님';
   overlay=new maps.CustomOverlay({map,position:point,content:label,yAnchor:1.2});
   observer=new ResizeObserver(()=>{map.relayout();map.setCenter(point);});observer.observe(canvas.current);setReady(true);
  }).catch(()=>{if(active)setError('지도 연결 실패 · 시설 없음이나 안전을 뜻하지 않습니다.');});
  return()=>{active=false;observer?.disconnect();overlay?.setMap(null);};
 },[item.id,item.lat,item.lng]);
 return <section className="registered-facility-map" aria-label={item.name+' 과거 등록위치 지도'}>
  <p className="registered-map-warning">과거 등록 위치입니다. 실제 출입구·현재 개방·진입 가능 여부는 미확인입니다.</p>
  <div ref={canvas} className="registered-map-canvas" role="region" aria-label={item.name+' 등록위치 바탕지도'}/>
  {!ready&&<p role="status">{error||'등록위치 지도 연결 중…'}</p>}
 </section>;
}
export function NationalFacilityCard({item,fetchedAt}:{item:NationalFacilityCardItem;fetchedAt:string}){
 const [showMap,setShowMap]=useState(false);
 useEffect(()=>setShowMap(false),[item.id]);
 return <article className="national-facility-card"><h5>{item.name}</h5>
 <p>현재 개방 미확인 · 실시간 빈자리 미확인</p>
 <details><summary>{item.name} 시설 상세·과거 등록위치</summary>
  <p>원본 주소: {item.address||'미제공'} · 등록 정원 {item.capacity??'미확인'}{item.capacity!==null?'명':''}</p>
  <p>시설목록 수신: {new Date(fetchedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})} KST · 이 시각이 현재 개방 확인 시각은 아닙니다.</p>
  <ShelterAccessibilityReference reference={item.accessibilityReference}/>
  <ul className="facility-access-checklist"><li>실제 대피용 출입구 좌표: 미확인</li><li>시설까지 실제 도로 통제·해제·방향: 미확인</li><li>마지막 보행 접근선·계단·경사 상태: 미확인</li></ul>
  <p>등록 정원은 빈자리가 아닙니다. 이 자료로 안전한 도보 경로나 현재 대피 가능 여부를 확정하지 않습니다.</p>
  <button type="button" className="registered-map-toggle" aria-expanded={showMap} onClick={()=>setShowMap(v=>!v)}>{showMap?'과거 등록위치 지도 닫기':'과거 등록위치 지도 보기'}</button>
  {showMap&&<RegisteredFacilityMap item={item}/>}
 </details></article>;
}
