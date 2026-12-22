import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRadarGrid,radarProductTime,radarProductMissing} from '../src/server/radarParser';
import {WeatherFeeds} from '../src/server/weatherFeeds';
import {DiagnosticClient} from '../src/server/providerDiagnostics';
import {dataReception} from '../src/domain/dataReception';
import {emptySnapshot} from '../src/domain/liveReception';
import type {LiveSnapshot} from '../src/types';

const binary=(values:number[],little=true)=>{
 const bytes=new Uint8Array(4+values.length*2),view=new DataView(bytes.buffer);
 view.setUint16(0,2,little);view.setUint16(2,2,little);
 values.forEach((value,index)=>view.setInt16(4+index*2,value,little));return bytes;
};
test('radar product time is KST, 5-minute aligned and at least 10 minutes behind now',()=>{
 assert.deepEqual(radarProductTime(Date.parse('2026-10-17T08:35:01Z')),{tm:'202610171725',observedAt:'2026-10-17T08:25:00.000Z'});
 assert.equal(radarProductTime(Date.parse('2026-10-17T15:01:00Z')).tm,'202610172350');
});
test('radar classifies the real 18-byte EUC-KR no-product response without logging its body',async()=>{
 const message=new Uint8Array([35,32,80,67,80,32,192,218,183,225,176,161,32,190,248,192,189,10]);
 assert.equal(message.length,18);assert.equal(new TextDecoder('euc-kr').decode(message).trim(),'# PCP 자료가 없음');
 assert.equal(radarProductMissing(message),true);assert.equal(radarProductMissing(new TextEncoder().encode('# PCP 자료가 없음\n')),true);
 assert.equal(radarProductMissing(new TextEncoder().encode('untrusted provider message')),false);
 const client=new DiagnosticClient(async()=>{},()=>{},async()=>new Response(message));
 const value=await new WeatherFeeds(client,{radarKey:()=> 'synthetic-test-key',weatherKey:()=>'',grid:()=>({nx:1,ny:1}),base:()=>({baseDate:'',baseTime:''})}).radar();
 assert.equal(value.dataAvailable,false);assert.equal(value.diagnostics[0].code,'product_unavailable');
 assert.equal(Object.hasOwn(value,'observedAt'),false);assert.doesNotMatch(JSON.stringify(value.diagnostics),/PCP 자료가 없음/);
});
test('radar accepts structurally complete little and big endian mm grids',()=>{
 for(const little of [true,false])assert.deepEqual(parseRadarGrid(binary([0,15,-25000,-30000],little)),{width:2,height:2,validCells:3});
});
test('radar rejects text, truncated header/data, odd payloads and appended bytes',()=>{
 for(const data of [new Uint8Array(),new Uint8Array(4),new TextEncoder().encode('synthetic no data!'),binary([0,1,2,3]).slice(0,11),new Uint8Array([...binary([0,1,2,3]),0,0])])assert.equal(parseRadarGrid(data),null);
});
test('radar outside-domain or invalid negative cells are not zero rainfall',()=>{
 assert.equal(parseRadarGrid(binary([-30000,-30000,-30000,-30000])),null);
 assert.equal(parseRadarGrid(binary([-1,-1,-1,-1])),null);
 assert.equal(parseRadarGrid(binary([-25000,-25000,-25000,-25000]))?.validCells,4);
});
test('radar requests explicit product time and mm unit, preserves original time through cache',async()=>{
 const now=Date.parse('2026-10-17T08:35:01Z');let calls=0,reservations=0;
 const client=new DiagnosticClient(async()=>{reservations++;},()=>{},async input=>{
   calls++;const query=new URL(String(input)).searchParams;
   assert.equal(query.get('tm'),'202610171725');assert.equal(query.get('unit'),'MM');assert.equal(query.get('disp'),'B');
   return new Response(binary([0,1,2,3]),{headers:{'content-type':'text/plain'}});
 },()=>now);
 const feeds=new WeatherFeeds(client,{radarKey:()=> 'synthetic-test-key',weatherKey:()=>'',grid:()=>({nx:1,ny:1}),base:()=>({baseDate:'',baseTime:''}),clock:()=>now});
 const value=await feeds.radar();assert.equal(value.dataAvailable,true);assert.equal(value.observedAt,'2026-10-17T08:25:00.000Z');assert.equal(value.unit,'mm');
 assert.equal(value.receivedAt,'2026-10-17T08:35:01.000Z');assert.equal(calls,1);assert.equal(reservations,1);
 const snapshot:LiveSnapshot={...emptySnapshot({lat:34.8806,lng:128.6211,address:'synthetic public-point fixture'}),radar:{ok:true,...value}};
 assert.equal(dataReception(snapshot,now)[4].state,'received');
 assert.equal(dataReception(snapshot,now+61*60000)[4].state,'stale');
 assert.equal(dataReception({...snapshot,radar:{...snapshot.radar,observedAt:undefined}},now)[4].state,'stale');
});
