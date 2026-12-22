import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {WeatherFeeds} from '../src/server/weatherFeeds';import {DiagnosticClient,ProviderFailure} from '../src/server/providerDiagnostics';
import {usableRain,usableForecast} from '../src/domain/risk';
const source=new URL('../../../../output/national-live-check-20261023/',import.meta.url);
const targets=JSON.parse(fs.readFileSync(new URL('targets.json',source),'utf8'));
const now=Date.parse(JSON.parse(fs.readFileSync(new URL('acquisition-result.json',source),'utf8')).finishedAt);
const raw=(code:string,kind:string)=>JSON.parse(fs.readFileSync(new URL(`sources/weather-${code}-${kind}.json`,source),'utf8'));
function fixture(index:number,mutate:(kind:string,rows:any[])=>void=()=>{}){
 const target=targets[index],diagnostics:any[]=[];let calls=0;
 const client=new DiagnosticClient(async()=>{},d=>{diagnostics.push(d);},async input=>{
  calls++;const operation=new URL(String(input)).pathname.split('/').at(-1)!;
  const value=raw(target.region.code,operation);mutate(operation,value.items);
  return Response.json({response:{header:{resultCode:value.resultCode},body:{items:{item:value.items},totalCount:value.totalCount}}});
 },()=>now);
 const feeds=new WeatherFeeds(client,{weatherKey:()=>'SYNTHETIC-NOT-A-REAL-KEY',radarKey:()=>{throw Error('OUT_OF_SCOPE');},grid:()=>target.region,
  base:()=>({baseDate:'20261023',baseTime:'0900'}),clock:()=>now});
 return {feeds,target,diagnostics,calls:()=>calls};
}
test('wrong observation grid is rejected instead of labelled as the requested region',async()=>{
 const f=fixture(0,(kind,rows)=>{if(kind==='getUltraSrtNcst')rows[0].nx++;});
 await assert.rejects(f.feeds.weather(f.target.region),e=>e instanceof ProviderFailure&&e.diagnostic.code==='invalid_payload');
});
test('wrong forecast grid is withheld while the matching observation is preserved',async()=>{
 const f=fixture(0,(kind,rows)=>{if(kind==='getUltraSrtFcst')rows[0].ny++;});
 const value=await f.feeds.weather(f.target.region);assert.equal(value.currentRainfall,0);assert.equal(value.expectedRainfall1h,null);
 assert.equal(value.diagnostics.find(d=>d.operation==='forecast')?.code,'invalid_payload');
});
for(const [index,target]of targets.entries()){
 test(target.label+': unchanged actual observation and forecast survive grid guard with original source times',async()=>{
  const f=fixture(index),value=await f.feeds.weather(target.region);
  assert(usableRain({ok:true,...value},now));assert(usableForecast({ok:true,...value},now));
  assert.equal(value.observedAt,'2026-10-23T00:00:00.000Z');assert.equal(value.forecastIssuedAt,'2026-10-23T00:00:00.000Z');assert.equal(value.forecastAt,'2026-10-23T02:00:00.000Z');
  assert.equal(value.diagnostics.length,2);assert(value.diagnostics.every(d=>d.code==='ok'));assert.equal(f.calls(),2);
 });
 test(target.label+': one wrong ancillary observation row blocks the entire observation',async()=>{
  const f=fixture(index,(kind,rows)=>{if(kind==='getUltraSrtNcst')rows.at(-1).ny++;});
  await assert.rejects(f.feeds.weather(target.region),e=>e instanceof ProviderFailure&&e.diagnostic.code==='invalid_payload'&&e.diagnostic.stage==='validation');
 });
 test(target.label+': mixed forecast grid never becomes a zero-rain forecast',async()=>{
  const f=fixture(index,(kind,rows)=>{if(kind==='getUltraSrtFcst')rows.at(-1).nx++;});const value=await f.feeds.weather(target.region);
  assert.equal(value.expectedRainfall1h,null);assert.equal(value.forecastAt,null);assert.equal(value.observedAt,'2026-10-23T00:00:00.000Z');
  assert.equal(value.diagnostics[1].code,'invalid_payload');
 });
}
for(const [label,bad]of [['missing',undefined],['null',null],['blank',''],['boolean',true],['object',{}],['negative',-1],['fraction',60.5]] as const){
 test('malformed observed grid rejected: '+label,async()=>{
  const f=fixture(0,(kind,rows)=>{if(kind==='getUltraSrtNcst')rows[0].nx=bad;});
  await assert.rejects(f.feeds.weather(f.target.region),e=>e instanceof ProviderFailure&&e.diagnostic.code==='invalid_payload');
 });
}
test('valid integer strings in provider grid are accepted, not confused with a different region',async()=>{
 const f=fixture(0,(_kind,rows)=>{for(const row of rows){row.nx=String(row.nx);row.ny=String(row.ny);}});
 assert(usableRain({ok:true,...await f.feeds.weather(f.target.region)},now));
});
