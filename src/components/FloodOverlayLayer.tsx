// 11-23 관제 지도 전용 '침수 예상 구역'(홍수위험지도 100년 빈도) 겹치기. 시민 지도에서는 쓰지 않는다.
import React,{useEffect,useState} from 'react';
import {Waves} from 'lucide-react';
import {FLOOD_PIN_LOOKUP_LIMIT,floodOverlayUrl,floodOverlayVisible,floodPinBadge} from '../domain/floodOverlay';
import type {LiveFloodZone} from '../types';
import '../control/flood-1123.css';

export type FloodOverlayState='off'|'zoom'|'shown'|'empty';
/** 화면 이동·확대가 끝날 때마다 그 범위 이미지 한 장을 받아 지도 왼쪽 위에 붙인다. 확대·축소 중에는 숨긴다. */
export function useFloodOverlay(ready:boolean,sdk:{current:any},map:{current:any},host:{current:HTMLElement|null},enabled:boolean){
  const [state,setState]=useState<FloodOverlayState>('off');
  useEffect(()=>{if(!ready||!enabled||!map.current){setState('off');return;}const m=sdk.current,kmap=map.current;let overlay:any=null,seq=0;
    const clear=()=>{overlay?.setMap(null);overlay=null;};
    const refresh=()=>{const my=++seq;clear();const el=host.current;if(!el)return;
      if(!floodOverlayVisible(kmap.getLevel())){setState('zoom');return;}
      const b=kmap.getBounds(),sw=b.getSouthWest(),ne=b.getNorthEast();
      const url=floodOverlayUrl({s:sw.getLat(),w:sw.getLng(),n:ne.getLat(),e:ne.getLng()},el.clientWidth,el.clientHeight);if(!url)return;
      const img=document.createElement('img');img.className='control-flood-overlay';img.alt='';img.width=el.clientWidth;img.height=el.clientHeight;
      img.onload=()=>{if(my===seq)setState('shown');};img.onerror=()=>{if(my!==seq)return;setState('empty');clear();};img.src=url;
      // 왼쪽 위 모서리에 붙이면 카카오가 화면 밖으로 보고 그리지 않는 일이 있어(운영 확인 11-23), 화면 가운데에 이미지 가운데를 맞춘다.
      overlay=new m.CustomOverlay({map:kmap,position:new m.LatLng((sw.getLat()+ne.getLat())/2,(sw.getLng()+ne.getLng())/2),content:img,xAnchor:0.5,yAnchor:0.5,zIndex:0});};
    m.event.addListener(kmap,'idle',refresh);m.event.addListener(kmap,'zoom_start',clear);refresh();
    return()=>{seq++;m.event.removeListener(kmap,'idle',refresh);m.event.removeListener(kmap,'zoom_start',clear);clear();};
  },[ready,enabled]);
  return state;
}
export const floodPointKey=(p:{lat:number;lng:number})=>p.lat.toFixed(5)+','+p.lng.toFixed(5);
/** 시설·사건 좌표마다 '구역 안'인지 조회(최대 FLOOD_PIN_LOOKUP_LIMIT곳, 서버 1시간 캐시). */
export function useFloodHits(points:ReadonlyArray<{lat:number;lng:number}>,enabled:boolean){
  const [hits,setHits]=useState<Record<string,LiveFloodZone>>({});
  const usable=points.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=32&&p.lat<=39&&p.lng>=124&&p.lng<=132);
  const keys=[...new Set(usable.map(floodPointKey))].slice(0,FLOOD_PIN_LOOKUP_LIMIT);const keyStr=keys.join('|');
  useEffect(()=>{if(!enabled||!keys.length){setHits({});return;}const controller=new AbortController();
    void Promise.all(keys.map(k=>{const [lat,lng]=k.split(',');return fetch('/api/flood-zone?'+new URLSearchParams({lat,lng}),{signal:controller.signal}).then(r=>r.ok?r.json():null).then(j=>[k,j] as const).catch(()=>[k,null] as const);}))
      .then(rows=>{if(!controller.signal.aborted)setHits(Object.fromEntries(rows.filter(([,j])=>j)) as Record<string,LiveFloodZone>);});
    return()=>controller.abort();
  },[enabled,keyStr]);
  return hits;
}
export function FloodOverlayToggle({on,onToggle,state,inZone}:{on:boolean;onToggle:()=>void;state:FloodOverlayState;inZone:number}){
  return <div className="control-flood-toggle"><button type="button" aria-pressed={on} onClick={onToggle}><Waves size={15}/>침수 예상 구역</button>
    {on&&<span className="control-flood-legend" role="status">{state==='zoom'?'확대하면 보여요':<><i className="d1"/>0.5m 미만<i className="d3"/>1m 이상{inZone>0&&<b> · 구역 안 {inZone}곳</b>}</>}</span>}</div>;
}
export const countInZone=(hits:Record<string,LiveFloodZone>)=>Object.values(hits).filter(h=>floodPinBadge(h)).length;
