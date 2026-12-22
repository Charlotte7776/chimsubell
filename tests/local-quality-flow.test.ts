import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFile} from 'node:fs/promises';
import {readLiveStream} from '../src/services/liveStream';
import {initialReception,liveReceptionReducer} from '../src/domain/liveReception';
import {assessRisk} from '../src/domain/risk';
import {dataReception} from '../src/domain/dataReception';
import {DashboardSources,DashboardRiskSummary} from '../src/components/DashboardCards';
import {homeDisclosure} from '../src/domain/homePresentation';
import type {LiveSnapshot,LiveUpdate} from '../src/types';
const now=Date.parse('2026-10-18T08:00:00Z'),at=new Date(now).toISOString(),point={lat:34.88,lng:128.62,address:'합성 통합 회귀시험'};
const snapshot=():LiveSnapshot=>({location:point,updatedAt:at,weather:{ok:true,observedAt:at,currentRainfall:0,expectedRainfall1h:0,forecastAt:new Date(now+3600000).toISOString()},traffic:{ok:true,fetchedAt:at,items:[]},shelters:{ok:true,fetchedAt:at,items:[]},river:{ok:false},radar:{ok:false}});
async function project(data:LiveSnapshot,truncated=false){
  let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:point});
  const events:LiveUpdate[]=[{type:'start',location:point,at},...(['location','weather','shelters','traffic','radar','river'] as const).filter(s=>!truncated||s!=='river').map(source=>({type:'source',source,data:data[source],at} as LiveUpdate)),...(!truncated?[{type:'complete',at} as LiveUpdate]:[])];
  const chunks=events.map(event=>'data: '+JSON.stringify(event)+'\n\n');
  const stream=new ReadableStream({start(c){for(const text of chunks)c.enqueue(new TextEncoder().encode(text));c.close();}});
  try{await readLiveStream(new Response(stream,{headers:{'Content-Type':'text/event-stream'}}),point,event=>{state=liveReceptionReducer(state,{type:'update',generation:1,event});});}
  catch(error){state=liveReceptionReducer(state,{type:'failure',generation:1,message:(error as Error).message,at});}
  return state;
}
for(const mode of ['all-missing','weather-fail','expired'] as const)test(`stream → state → risk → dashboard: ${mode} cannot become low/safe`,async()=>{
  const data=snapshot();
  if(mode==='all-missing')for(const source of ['weather','traffic','river','shelters','radar'] as const)(data as any)[source]={ok:false};
  if(mode==='weather-fail')data.weather={ok:false,message:'합성 504'};
  if(mode==='expired'){data.weather.observedAt=new Date(now-3*3600000).toISOString();data.traffic!.fetchedAt=data.weather.observedAt;}
  const state=await project(data),result=state.snapshot!;
  const risk=assessRisk({weather:result.weather,river:result.river,traffic:result.traffic!},now);
  assert.equal(risk.level,'판단 보류');assert.equal(risk.score,null);assert.ok(Object.values(state.pending).every(v=>!v));
  const html=renderToStaticMarkup(React.createElement(DashboardRiskSummary,{risk,onInspect:()=>{},disclosure:homeDisclosure({risk,snapshot:result,synthetic:false,loading:false,offline:false,now})}));
  assert.match(html,/판단 보류/);assert.doesNotMatch(html,/>안전</);
});
test('truncated stream retains earlier feeds and clears pending river without inventing zero',async()=>{
  const state=await project(snapshot(),true);assert.ok(state.error);assert.equal(state.snapshot!.weather.currentRainfall,0);assert.equal(state.snapshot!.shelters.ok,true);assert.equal(state.snapshot!.river.ok,false);assert.equal(state.snapshot!.river.waterLevel,undefined);assert.ok(Object.values(state.pending).every(v=>!v));
});
test('retained radar keeps original observation time in the dashboard',async()=>{
  const data=snapshot();data.radar={ok:true,connected:true,dataAvailable:true,usingLastValid:true,latestAttemptOk:false,observedAt:new Date(now-20*60000).toISOString(),receivedAt:new Date(now-10*60000).toISOString(),lastAttemptAt:at};
  const result=(await project(data)).snapshot!,feeds=dataReception(result,now);
  const html=renderToStaticMarkup(React.createElement(DashboardSources,{feeds,synthetic:false,onOpen:()=>{}}));
  assert.match(html,/이전 정상자료/);assert.equal(result.radar.observedAt,data.radar.observedAt);
});
test('navigation accessibility rules prevent fixed-width overflow in the top menu',async()=>{
  const source=await readFile('src/components/BottomNavigation.tsx','utf8'),css=await readFile('src/ui-refinement.css','utf8');
  assert.match(css,/grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);assert.match(css,/min-width:0/);
  assert.doesNotMatch(source,/min-w-\[64px\]|bottom-0/);assert.match(source,/aria-current/);
  assert.match(css,/font-size:14px/);assert.match(css,/prefers-reduced-motion/);
  assert.match(css,/primary-navigation\{position:static/);assert.match(css,/citizen-screen-frame\{flex:1;min-height:0/);
  assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});
