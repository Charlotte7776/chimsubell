import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessRisk,isFresh,observationTime,usableTraffic,routeRainRisk} from '../src/domain/risk';
import {currentLiveValues} from '../src/domain/livePresentation';
import {dataReception} from '../src/domain/dataReception';
import {emptySnapshot,initialReception,liveReceptionReducer,LIVE_SOURCES} from '../src/domain/liveReception';
import {LiveHub,type SourceReaders} from '../src/server/liveHub';
import {parseKmaWeather,parseRainfall} from '../src/server/weatherParser';
import {parseShelterPage} from '../src/server/shelterPage';
import {parseTrafficXml} from '../src/domain/traffic';
import {selectRoute} from '../src/domain/routing';
import {readLiveStream} from '../src/services/liveStream';
import type {LiveSnapshot,LiveSource,LiveSourceUpdate,LiveUpdate,RiskZone,RouteCandidate} from '../src/types';

const now=Date.parse('2026-10-14T06:10:00Z'),at=new Date(now).toISOString(),point={lat:34.8806,lng:128.6211};
const snapshot=():LiveSnapshot=>({...emptySnapshot({...point,address:'synthetic-test-only'}),updatedAt:at,
  weather:{ok:true,observedAt:at,currentRainfall:0,expectedRainfall1h:0,forecastAt:new Date(now+3600000).toISOString(),forecastIssuedAt:at,hourly:[{at:new Date(now+3600000).toISOString(),rainfall:0}]},
  traffic:{ok:true,fetchedAt:at,items:[],omittedCount:0},river:{ok:true,waterLevel:0,status:'안전',observedAt:at,thresholdAvailable:true,basinMatched:true,distanceKm:1},
  shelters:{ok:true,fetchedAt:at,items:[]},radar:{ok:true,connected:true,dataAvailable:true,width:2305,height:2881,observedAt:at,receivedAt:at}});
const baseReaders=(data=snapshot()):SourceReaders=>({location:async()=>data.location,weather:async()=>data.weather,river:async()=>data.river,radar:async()=>data.radar,shelters:async()=>data.shelters,traffic:async()=>data.traffic!});
const fail=(error:unknown)=>({ok:false as const,message:error instanceof Error?error.message:'synthetic failure'});
const deadlines=Object.fromEntries(LIVE_SOURCES.map(source=>[source,20])) as Record<LiveSource,number>;
const gate=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>resolve=done);return {promise,resolve};};
const closure:RiskZone={id:'test-closure',name:'합성 통제',description:'test-only',type:'통제',severity:'blocked',...point};
const candidate:RouteCandidate={id:'test-road',distanceKm:1,durationMinutes:3,path:[{lat:34.89,lng:128.62},{lat:34.89,lng:128.63}],roadNames:['합성 도로'],guides:[],status:'candidate',hazardIds:[],reasons:[]};

for(const source of LIVE_SOURCES)test(`fault: ${source} never resolves; remaining institutions still settle`,async()=>{
  const readers=baseReaders();(readers as any)[source]=()=>new Promise(()=>{});
  const events:LiveUpdate[]=[],hub=new LiveHub(readers,fail,()=>now,1,5,deadlines);
  const result=await hub.subscribe(point,e=>events.push(e)).completion;
  assert.equal(events.filter(e=>e.type==='source').length,6);assert.equal(events.at(-1)?.type,'complete');
  if(source!=='location'){assert.equal(result[source]?.ok,false);assert.match(result[source]?.message??'',/제한시간/);}
  else assert.equal(result.location.address,'주소 확인 불가');
  for(const other of LIVE_SOURCES)if(other!==source&&other!=='location')assert.equal(result[other]?.ok,true);
});
test('fault: late success after source deadline cannot overwrite published failure',async()=>{
  const slow=gate<LiveSnapshot['traffic']>(),readers=baseReaders(),events:LiveUpdate[]=[];readers.traffic=()=>slow.promise;
  const result=await new LiveHub(readers,fail,()=>now,1,5,deadlines).subscribe(point,e=>events.push(e)).completion;
  assert.equal(result.traffic?.ok,false);const count=events.length;slow.resolve(snapshot().traffic!);await new Promise<void>(r=>setImmediate(r));
  assert.equal(events.length,count);assert.equal(result.traffic?.ok,false);
});
test('fault: directions inputs do not wait for a stalled radar or facility listing',async()=>{
  const slow=gate<LiveSnapshot['shelters']>(),readers=baseReaders();readers.shelters=()=>slow.promise;
  const hub=new LiveHub(readers,fail,()=>now,1,5,{...deadlines,shelters:1000});
  try {const result=await hub.readSources(point,['weather','river','traffic']);assert.equal(result.weather.ok,true);assert.equal(result.traffic?.ok,true);assert.equal(result.shelters.ok,false);}
  finally{slow.resolve(snapshot().shelters);await hub.subscribe(point,()=>{}).completion;}
});
test('fault: a 429-like reader failure is isolated, and a later expired job recovers',async()=>{
  let clock=now,bad=true;const readers=baseReaders();readers.traffic=async()=>{if(bad)throw new Error('합성 HTTP 429');return snapshot().traffic!;};
  const hub=new LiveHub(readers,fail,()=>clock,100,5,deadlines);
  assert.equal((await hub.subscribe(point,()=>{}).completion).traffic?.ok,false);bad=false;
  assert.equal((await hub.subscribe(point,()=>{}).completion).traffic?.ok,false);clock+=101;
  assert.equal((await hub.subscribe(point,()=>{}).completion).traffic?.ok,true);
});
test('fault: multi-day refresh simulation never re-stamps original old observations',async()=>{
  let clock=now;const hub=new LiveHub(baseReaders(),fail,()=>clock,1,2,deadlines);
  for(let cycle=0;cycle<96;cycle++){
    const data=await hub.subscribe(point,()=>{}).completion;
    assert.equal(data.weather.observedAt,at);assert.equal(data.traffic?.fetchedAt,at);
    const risk=assessRisk({weather:data.weather,river:data.river,traffic:data.traffic!},clock);
    if(cycle>0){assert.equal(risk.level,'판단 보류');assert.equal(risk.score,null);assert.equal(dataReception(data,clock)[2].state,'stale');}
    if(cycle>52)assert.ok(dataReception(data,clock).every(f=>f.state==='stale')); // 11-23 대피시설 명단은 26시간(하루 갱신 + 여유 2시간) 뒤
    clock+=30*60000;
  }
});
test('fault: same-location refresh cannot retain previous value for a failed feed',()=>{
  let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:snapshot().location});
  for(const source of LIVE_SOURCES)state=liveReceptionReducer(state,{type:'update',generation:1,event:{type:'source',source,data:snapshot()[source],at} as LiveSourceUpdate});
  state=liveReceptionReducer(state,{type:'begin',generation:2,location:snapshot().location});
  state=liveReceptionReducer(state,{type:'update',generation:2,event:{type:'source',source:'weather',data:{ok:false,message:'합성 timeout'},at}});
  assert.equal(state.snapshot?.weather.currentRainfall,undefined);assert.equal(state.snapshot?.risk?.level,'판단 보류');
});
test('fault: fresh low rain with missing traffic never means low risk',()=>{
  const data=snapshot();data.traffic={ok:false};const risk=assessRisk(data as Required<Pick<LiveSnapshot,'weather'|'river'|'traffic'>>,now);
  assert.equal(risk.level,'판단 보류');assert.equal(risk.score,null);assert.equal(risk.factors?.find(f=>f.id==='traffic')?.score,null);
});
for(const bad of [{ok:true,fetchedAt:at},{ok:true,fetchedAt:at,items:null},{ok:true,fetchedAt:at,items:[],omittedCount:1},{ok:true,fetchedAt:at,items:[{...closure,lat:NaN}]}])
  test(`fault: incomplete traffic ${JSON.stringify(bad)} is not a verified zero`,()=>{
    const data=snapshot();data.traffic=bad as any;assert.equal(usableTraffic(data.traffic,now),false);assert.equal(dataReception(data,now)[2].state,'missing');
    assert.equal(assessRisk(data as any,now).level,'판단 보류');
    assert.equal(selectRoute([candidate],[],{trafficOk:usableTraffic(data.traffic,now),trafficAt:at,severeRain:false,now}).status,'unverified');
  });
test('fault: incomplete traffic still escalates a valid known closure, even with no other feeds',()=>{
  const risk=assessRisk({weather:{ok:false},river:{ok:false},traffic:{ok:true,fetchedAt:at,items:[closure],omittedCount:1}},now);
  assert.ok(['경계','위험'].includes(risk.level!));assert.ok(risk.score!>=70);
});
test('fault: high observed rainfall remains an alert when all other institutions fail',()=>{
  const risk=assessRisk({weather:{...snapshot().weather,currentRainfall:85},river:{ok:false},traffic:{ok:false}},now);
  assert.equal(risk.level,'위험');assert.ok(risk.score!>=90);
});
test('fault: expired heavy-rain observation does not remain a current road exclusion',()=>{
  const weather={...snapshot().weather,currentRainfall:85,expectedRainfall1h:0};assert.equal(routeRainRisk(weather,now),true);
  assert.equal(routeRainRisk({...weather,observedAt:new Date(now-121*60000).toISOString()},now),false);
});
test('fault: an expired forecast cannot remain a current road exclusion',()=>{
  const weather={...snapshot().weather,currentRainfall:0,expectedRainfall1h:80};assert.equal(routeRainRisk(weather,now),true);
  assert.equal(routeRainRisk({...weather,forecastAt:new Date(now-60000).toISOString()},now),false);
});
test('fault: actual zero readings stay numeric, missing values do not become zero',()=>{
  assert.equal(currentLiveValues(snapshot(),now).weather.currentRainfall,0);assert.equal(currentLiveValues(snapshot(),now).weather.riverLevel,0);
  const bad=snapshot();bad.weather.currentRainfall=undefined;bad.river.waterLevel=undefined;
  assert.ok(Number.isNaN(currentLiveValues(bad,now).weather.currentRainfall));assert.ok(Number.isNaN(currentLiveValues(bad,now).weather.riverLevel));
  assert.equal(dataReception(bad,now)[0].state,'missing');assert.equal(assessRisk(bad as any,now).factors?.find(f=>f.id==='river')?.available,false);
});
test('fault: old or offline metrics and forecast bars disappear, evidence keeps original times',()=>{
  for(const [time,offline] of [[now+25*3600000,false],[now,true]] as const){
    const data=snapshot(),current=currentLiveValues(data,time,offline);
    for(const value of [current.weather.currentRainfall,current.weather.expectedRainfall1h,current.weather.riverLevel])assert.ok(Number.isNaN(value));
    assert.deepEqual(current.hourly,[]);assert.deepEqual(current.shelters,[]);assert.deepEqual(current.riskZones,[]);
    assert.equal(data.weather.observedAt,at);assert.equal(data.shelters.fetchedAt,at);
  }
});
test('fault: future and malformed dates cannot roll into a fresh observation',()=>{
  for(const value of ['202602301510','202613141510','202610142510','2026-02-30T15:10:00+09:00','2026-10-14T15:70:00+09:00','invalid'])assert.ok(Number.isNaN(observationTime(value)),value);
  assert.equal(isFresh(new Date(now+6*60000).toISOString(),120,now),false);
  assert.equal(observationTime('2026-10-14T15:10+09:00'),now);assert.equal(observationTime('20261014151000'),now);
});
const body=(rows:any[],code='00')=>({response:{header:{resultCode:code},body:{items:{item:rows}}}});
const observation=(value:any='0',date='20261014')=>({category:'RN1',obsrValue:value,baseDate:date,baseTime:'1500'});
const forecastRow=(value:any='강수없음',time='1600')=>({category:'RN1',fcstValue:value,baseDate:'20261014',baseTime:'1430',fcstDate:'20261014',fcstTime:time});
const forecastBase={baseDate:'20261014',baseTime:'1430'};
test('fault: KMA original old RN1 time is never replaced by request or arrival time',()=>{
  const weather=parseKmaWeather(body([observation('0','20261013')]),body([forecastRow()]),forecastBase,now);
  assert.equal(weather.observedAt,'2026-10-13T06:00:00.000Z');assert.equal(assessRisk({weather:{ok:true,...weather},river:{ok:false},traffic:snapshot().traffic!},now).level,'판단 보류');
});
for(const rows of [[],[observation(null)],[observation('자료 없음')],[observation('-999')],[observation('0','20260230')],[observation(),observation()]])
  test(`fault: missing or corrupt RN1 ${JSON.stringify(rows)} rejects zero fallback`,()=>assert.throws(()=>parseKmaWeather(body(rows),null,forecastBase,now)));
test('fault: valid observation survives forecast rejection, missing forecast is null',()=>{
  const weather=parseKmaWeather(body([observation()]),body([forecastRow()],'03'),forecastBase,now);
  assert.equal(weather.currentRainfall,0);assert.equal(weather.expectedRainfall1h,null);assert.equal(weather.temperature,undefined);
});
test('fault: malformed or duplicate forecast rows cannot silently substitute another hour',()=>{
  const duplicate=parseKmaWeather(body([observation()]),body([forecastRow(),forecastRow('80')]),forecastBase,now);
  assert.deepEqual(duplicate.hourly,[]);assert.equal(duplicate.expectedRainfall1h,null);
  const bad=parseKmaWeather(body([observation()]),body([forecastRow('자료 없음')]),forecastBase,now);assert.equal(bad.expectedRainfall1h,null);
});
test('fault: rainfall placeholders are not observations, true reported zero remains zero',()=>{
  for(const value of [null,undefined,'','자료 없음','관측 없음','-999','NaN','error 0','trace unknown'])assert.equal(parseRainfall(value),null);
  for(const value of [0,'0','0 mm','강수없음'])assert.equal(parseRainfall(value),0);
});
for(const bad of [{header:{resultCode:'03'},totalCount:0,body:[]},{header:{resultCode:'00'},totalCount:5,body:[]},{header:{resultCode:'00'},totalCount:5,body:{}},{header:{resultCode:'00'},totalCount:'NaN',body:[]},{header:{resultCode:'00'},totalCount:9999999,body:[{}]}])
  test(`fault: malformed facility response ${JSON.stringify(bad)} does not become zero facilities`,()=>assert.throws(()=>parseShelterPage(bad)));
test('fault: genuine empty facility response is distinguishable from malformed listing',()=>assert.deepEqual(parseShelterPage({header:{resultCode:'00'},totalCount:0,body:[]}),{totalCount:0,items:[]}));
test('fault: invalid UTIC coordinates retain omitted-count evidence and prevent clear-path guidance',()=>{
  const xml='<result><record><incidentTitle>도로 침수 통제</incidentTitle><locationDataY>0</locationDataY><locationDataX>0</locationDataX></record></result>';
  const traffic={ok:true,fetchedAt:at,...parseTrafficXml(xml,now)};assert.equal(traffic.omittedCount,1);assert.equal(traffic.items.length,0);assert.equal(usableTraffic(traffic,now),false);
});
test('fault: terminal stream completion does not hang on a proxy keeping the body open',async()=>{
  const data=snapshot(),events:LiveUpdate[]=[{type:'start',location:point,at},...LIVE_SOURCES.map(source=>({type:'source',source,data:data[source],at} as LiveSourceUpdate)),{type:'complete',at}];
  let cancelled=false;const body=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode(events.map(e=>`data: ${JSON.stringify(e)}\n\n`).join('')));},cancel(){cancelled=true;}});
  const received:LiveUpdate[]=[];await readLiveStream(new Response(body,{headers:{'Content-Type':'text/event-stream'}}),point,e=>received.push(e));
  assert.equal(received.length,8);assert.equal(cancelled,true);assert.equal(body.locked,false);
});
