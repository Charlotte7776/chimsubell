import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLiveStream} from '../src/services/liveStream';
import {LIVE_SOURCES,initialReception,liveReceptionReducer,emptySnapshot} from '../src/domain/liveReception';
import {assessRisk} from '../src/domain/risk';
import {currentLiveValues} from '../src/domain/livePresentation';
import {dataReception} from '../src/domain/dataReception';
import {responseMessage} from '../src/services/responseMessage';
import type {LiveUpdate,LiveSnapshot} from '../src/types';

const now=Date.parse('2026-10-18T13:42:00Z'),at=new Date(now).toISOString(),point={lat:34.88,lng:128.62,address:'격리 합성 시험'};
const baseline=():LiveSnapshot=>({...emptySnapshot(point),updatedAt:at,weather:{ok:true,observedAt:at,currentRainfall:0,forecastIssuedAt:at,forecastAt:new Date(now+3600000).toISOString(),expectedRainfall1h:0,forecastAmount:{kind:'none'}},traffic:{ok:true,fetchedAt:at,items:[]},shelters:{ok:true,fetchedAt:at,items:[]}});
const events=(snapshot=baseline()):LiveUpdate[]=>[{type:'start',location:point,at},...LIVE_SOURCES.map(source=>({type:'source',source,data:snapshot[source],at} as LiveUpdate)),{type:'complete',at}];
const encode=(values:LiveUpdate[])=>values.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('');
const response=(values:LiveUpdate[])=>new Response(encode(values),{headers:{'Content-Type':'text/event-stream'}});
const state=()=>liveReceptionReducer(initialReception,{type:'begin',generation:1,location:point});

test('a truncated stream keeps arrived weather but not an old low-risk traffic conclusion',async()=>{
 let s=state();const values=events().filter(e=>e.type!=='complete'&&!(e.type==='source'&&e.source==='traffic'));
 await assert.rejects(readLiveStream(response(values),point,e=>{s=liveReceptionReducer(s,{type:'update',generation:1,event:e});}),/중간에 종료/);
 s=liveReceptionReducer(s,{type:'failure',generation:1,message:'연결 중단',at});
 assert.equal(s.snapshot!.weather.currentRainfall,0);assert.equal(assessRisk(s.snapshot! as any,now).level,'판단 보류');assert.ok(Object.values(s.pending).every(p=>!p));
});
test('abort during a stalled read cancels the reader, releases its lock and permits a later clean run',async()=>{
 const controller=new AbortController();let cancelCount=0;
 const body=new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode(encode(events().slice(0,2))));},cancel(){cancelCount++;}});
 const res=new Response(body,{headers:{'Content-Type':'text/event-stream'}});let s=state(),received=0;
 const reading=readLiveStream(res,point,e=>{received++;s=liveReceptionReducer(s,{type:'update',generation:1,event:e});},controller.signal);
 await new Promise<void>(r=>setImmediate(r));controller.abort();await assert.rejects(reading);assert.equal(cancelCount,1);assert.equal(res.body!.locked,false);assert.equal(received,2);
 s=liveReceptionReducer(s,{type:'begin',generation:2,location:point});await readLiveStream(response(events()),point,e=>{s=liveReceptionReducer(s,{type:'update',generation:2,event:e});});assert.equal(assessRisk(s.snapshot! as any,now).level,'낮음');
});
test('a late completion from a disconnected query cannot overwrite recovered observations',()=>{
 let s=state();s=liveReceptionReducer(s,{type:'begin',generation:2,location:point});
 const high={type:'source',source:'weather',at,data:{...baseline().weather,currentRainfall:85}} as const;
 s=liveReceptionReducer(s,{type:'update',generation:2,event:high});const recovered=s;
 s=liveReceptionReducer(s,{type:'update',generation:1,event:{...high,data:{...high.data,currentRainfall:0}}});assert.equal(s,recovered);assert.equal(s.snapshot!.weather.currentRainfall,85);
});
test('retained source times expire without a new response and cannot look refreshed',()=>{
 const data=baseline();data.weather.currentRainfall=85;
 assert.equal(assessRisk(data as any,now).level,'위험');
 const later=now+121*60000;assert.ok(Number.isNaN(currentLiveValues(data,later).weather.currentRainfall));assert.equal(assessRisk(data as any,later).level,'판단 보류');assert.equal(data.weather.observedAt,at);assert.equal(dataReception(data,later).find(f=>f.id==='weather')!.state,'stale');
});
for(const status of [401,403,429,500,503])test(`HTTP ${status} ends the stream with an explicit failure instead of success/zero`,async()=>{
 let received=0;await assert.rejects(readLiveStream(new Response('null',{status,headers:{'Content-Type':'application/json'}}),point,()=>received++),/조회에 실패/);assert.equal(received,0);
});
test('non-string, oversized and markup error messages are not used as a user-facing service explanation',()=>{
 for(const message of [null,{},'x'.repeat(201),'<script>synthetic</script>','bad\nheader'])assert.equal(responseMessage({message},'fallback'),'fallback');assert.equal(responseMessage({message:' 자료 조회 지연 '},'fallback'),'자료 조회 지연');
});
