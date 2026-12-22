import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {WeatherFeeds} from '../src/server/weatherFeeds';import {DiagnosticClient,ProviderFailure} from '../src/server/providerDiagnostics';
import {initialReception,liveReceptionReducer,LIVE_SOURCES} from '../src/domain/liveReception';import {readLiveStream} from '../src/services/liveStream';
import {currentLiveValues} from '../src/domain/livePresentation';import {NationalService,facilitySummary} from '../src/server/nationalService';import {OfficialAlerts} from '../src/server/officialAlerts';import {parseNationalResult} from '../src/domain/nationalResult';
import type {LiveSource,LiveUpdate,LiveSourceUpdate,LiveSnapshot} from '../src/types';
const source=new URL('../../../../output/national-live-check-20261023/',import.meta.url),read=(file:string)=>JSON.parse(fs.readFileSync(new URL(file,source),'utf8'));
const targets=read('targets.json'),weather=read('validated-weather.json'),facilities=read('sources/shelters-national.json'),traffic=read('sources/traffic-national.json'),now=Date.parse(read('acquisition-result.json').finishedAt),at=new Date(now).toISOString();
function snapshot(index:number):LiveSnapshot{return {location:{...targets[index].region,address:targets[index].region.name},weather:{...weather[index]},river:{ok:false},radar:{ok:false},shelters:{ok:true,fetchedAt:facilities.fetchedAt,totalCount:facilities.totalCount,items:[]},traffic:{...traffic,items:[]},updatedAt:at};}
const frames=(events:LiveUpdate[])=>events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('');
const response=(events:LiveUpdate[])=>new Response(frames(events),{headers:{'content-type':'text/event-stream'}});
const events=(s:LiveSnapshot,sources:readonly LiveSource[]=LIVE_SOURCES):LiveUpdate[]=>[{type:'start',location:s.location,at},...sources.map(source=>({type:'source',source,data:s[source],at} as LiveSourceUpdate)),{type:'complete',at}];
for(const [index,t]of targets.entries()){
 test(t.label+': interrupted stream retains arrived weather, marks missing road as failed, then recovers',async()=>{
  const s=snapshot(index);let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:s.location});
  const partial=events(s,['weather','shelters']).slice(0,-1);
  await assert.rejects(readLiveStream(response(partial),s.location,event=>{state=liveReceptionReducer(state,{type:'update',generation:1,event});}),/중간에 종료/);
  state=liveReceptionReducer(state,{type:'failure',generation:1,message:'합성 연결 끊김',at});
  assert(state.snapshot?.weather.ok);assert.equal(state.snapshot?.traffic?.ok,false);assert.equal(state.snapshot?.traffic?.items,undefined);assert(!currentLiveValues(state.snapshot,now).trafficReady);
  state=liveReceptionReducer(state,{type:'begin',generation:2,location:s.location});
  await readLiveStream(response(events(s)),s.location,event=>{state=liveReceptionReducer(state,{type:'update',generation:2,event});});
  assert(currentLiveValues(state.snapshot,now).trafficReady);assert(Object.values(state.pending).every(v=>!v));assert.equal(state.snapshot?.weather.observedAt,s.weather.observedAt);
 });
 test(t.label+': late previous-region packet cannot overwrite this region or restore stale data',()=>{
  const old=snapshot((index+1)%targets.length),s=snapshot(index);let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:old.location});
  state=liveReceptionReducer(state,{type:'begin',generation:2,location:s.location});const current=state;
  for(const event of events(old))state=liveReceptionReducer(state,{type:'update',generation:1,event});
  assert.equal(state,current);assert.equal(state.snapshot?.weather.ok,false);assert.equal(state.snapshot?.location.lat,s.location.lat);
 });
}
for(const scenario of ['503','429','timeout','html','wrong-grid'] as const)test('weather '+scenario+' is explicit failure with no hidden retry; next explicit read can recover',async()=>{
 let broken=true,calls=0;const diagnostics:any[]=[];const target=targets[0];
 const client=new DiagnosticClient(async()=>{},d=>{diagnostics.push(d);},async input=>{
  calls++;const operation=new URL(String(input)).pathname.split('/').at(-1)!;
  if(broken&&operation==='getUltraSrtNcst'){
   if(scenario==='503'||scenario==='429')return new Response('synthetic failure',{status:Number(scenario)});
   if(scenario==='timeout')throw Object.assign(new Error('synthetic private exception'),{cause:{code:'ETIMEDOUT'}});
   if(scenario==='html')return new Response('<html>synthetic error</html>',{headers:{'content-type':'text/html'}});
  }
  const d=read(`sources/weather-${target.region.code}-${operation}.json`);if(broken&&scenario==='wrong-grid'&&operation==='getUltraSrtNcst')d.items[0].nx++;
  return Response.json({response:{header:{resultCode:'00'},body:{items:{item:d.items}}}});
 },()=>now);
 const f=new WeatherFeeds(client,{weatherKey:()=>'SYNTHETIC',radarKey:()=>'',grid:()=>target.region,base:()=>({baseDate:'20261023',baseTime:'0900'}),clock:()=>now});
 await assert.rejects(f.weather(target.region),e=>e instanceof ProviderFailure);await new Promise(r=>setImmediate(r));assert.equal(calls,2);
 broken=false;const value=await f.weather(target.region);assert.equal(calls,4);assert.equal(value.observedAt,weather[0].observedAt);assert.equal(value.expectedRainfall1h,weather[0].expectedRainfall1h);
 assert(!JSON.stringify(diagnostics).includes('private exception'));assert(value.diagnostics.every(d=>d.code==='ok'));
});
test('budget refusal does not enter a fetcher or silently substitute a dry observation',async()=>{
 let calls=0;const client=new DiagnosticClient(async()=>{throw Error('시연 서버의 제공기관 일일 호출 제한에 도달했습니다. 새 자료 수신이 보류됩니다.');},()=>{},async()=>{calls++;throw Error('must not fetch');},()=>now);
 const f=new WeatherFeeds(client,{weatherKey:()=>'SYNTHETIC',radarKey:()=>'',grid:()=>targets[0].region,base:()=>({baseDate:'20261023',baseTime:'0900'}),clock:()=>now});
 await assert.rejects(f.weather(targets[0].region),e=>e instanceof ProviderFailure&&e.diagnostic.code==='daily_limit');assert.equal(calls,0);
});
test('expired original receipts are not refreshed by a new stream envelope',async()=>{
 const s=snapshot(0),late=now+25*3600000,lateAt=new Date(late).toISOString();let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:s.location});
 for(const event of events(s).map(e=>({...e,at:lateAt})))state=liveReceptionReducer(state,{type:'update',generation:1,event});
 const value=currentLiveValues(state.snapshot,late);assert(!value.trafficReady);assert(!value.shelterReady);assert(Number.isNaN(value.weather.currentRainfall));assert.equal(state.snapshot?.weather.observedAt,s.weather.observedAt);assert.equal(state.snapshot?.shelters.fetchedAt,s.shelters.fetchedAt);
});
test('incomplete facility source is unavailable, never displayed as a healthy empty list',async()=>{
 const service=new NationalService({archive:weather,facilities:async()=>({...facilities,totalCount:facilities.totalCount+1}),alerts:new OfficialAlerts({key:()=>undefined}),clock:()=>now});
 const result=await service.read(targets[0].region.code);assert.equal(result.shelters.state,'unlinked');assert.equal(result.weather.state,'received');assert.equal(result.alerts.state,'unlinked');
});
test('stale facility source stays stale in a successful new national response',()=>{
 const result=facilitySummary(targets[0].region,facilities,now+86400001);assert.equal(result.state,'stale');assert.equal(result.fetchedAt,facilities.fetchedAt);assert.equal(result.matchedCount,48);
});
test('wrong regional response rejected before it reaches the currently selected view',async()=>{
 const service=new NationalService({archive:weather,facilities:async()=>facilities,alerts:new OfficialAlerts({key:()=>undefined}),clock:()=>now});
 const result=await service.read(targets[0].region.code);assert.throws(()=>parseNationalResult(result,targets[1].region.code),/NATIONAL_RESULT_INVALID/);
});
