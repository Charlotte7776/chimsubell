import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DiagnosticClient,DiagnosticJournal,ProviderFailure,LiveSourceDeadline,sourceDeadlineDiagnostic,safeDiagnostic,type ProviderDiagnostic} from '../src/server/providerDiagnostics';
import {WeatherFeeds} from '../src/server/weatherFeeds';

const now=Date.parse('2026-10-17T06:10:00Z'), marker='TEST-KEY-PRIVATE-DO-NOT-LOG';
const secretUrl=()=>new URL('https://synthetic.example/feed?authKey='+marker+'&lat=34.8806&lng=128.6211');
const envelope=(rows:any[],code='00')=>({response:{header:{resultCode:code,resultMsg:marker},body:{items:{item:rows}}}});
const observation=()=>({nx:92,ny:69,category:'RN1',baseDate:'20261017',baseTime:'1500',obsrValue:'0'});
const forecast=()=>({nx:92,ny:69,category:'RN1',baseDate:'20261017',baseTime:'1430',fcstDate:'20261017',fcstTime:'1600',fcstValue:'강수없음'});
const isForecast=(input:RequestInfo|URL)=>new URL(String(input)).pathname.endsWith('/getUltraSrtFcst');
const fixtures=(fetcher:typeof fetch,reserve:()=>Promise<void>=async()=>{})=>{
  const records:ProviderDiagnostic[]=[];
  const client=new DiagnosticClient(reserve,entry=>{records.push(entry);},fetcher,()=>now);
  const feeds=new WeatherFeeds(client,{weatherKey:()=>marker,radarKey:()=>marker,grid:()=>({nx:92,ny:69}),base:c=>({baseDate:'20261017',baseTime:c===45?'1400':'1500'}),clock:()=>now});
  return {records,client,feeds};
};
async function failure(promise:Promise<unknown>) {try{await promise;}catch(e){assert.ok(e instanceof ProviderFailure);return e.diagnostic;}throw new Error('Expected structured failure');}

for(const status of [401,429,503])test(`diagnostics: HTTP ${status} is separate from connection and payload failures`,async()=>{
  const f=fixtures(async()=>new Response(marker,{status}));
  const d=await failure(f.client.read('weather','observation',secretUrl,'json',25000,v=>v));
  assert.equal(d.code,'http_error');assert.equal(d.stage,'request');assert.equal(d.httpStatus,status);
  assert.ok(!JSON.stringify(f.records).includes(marker));assert.ok(!JSON.stringify(f.records).includes('34.8806'));
});
for(const networkCode of ['ENOTFOUND','ECONNRESET','UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED'])test(`diagnostics: safe transport cause ${networkCode} is retained without raw exception`,async()=>{
  const f=fixtures(async()=>{throw Object.assign(new Error(marker+secretUrl()),{cause:{code:networkCode,hostname:marker,address:'34.8806'}});});
  const d=await failure(f.client.read('radar','radar_grid',secretUrl,'binary',40000,v=>v));
  assert.equal(d.networkCode,networkCode);assert.ok(['network','tls','timeout'].includes(d.code));
  assert.ok(!JSON.stringify(f.records).includes(marker));
});
test('diagnostics: budget rejection never starts an upstream request',async()=>{
  let calls=0;const f=fixtures(async()=>{calls++;return new Response('{}');},async()=>{throw new Error('시연 서버의 제공기관 일일 호출 제한에 도달했습니다. 새 자료 수신이 보류됩니다.');});
  const d=await failure(f.client.read('weather','observation',secretUrl,'json',25000,v=>v));
  assert.equal(calls,0);assert.equal(d.code,'daily_limit');assert.equal(d.stage,'budget');
});
test('diagnostics: configuration failure has no raw setting or credential message',async()=>{
  const f=fixtures(async()=>{throw new Error('must not fetch');});
  const d=await failure(f.client.read('weather','observation',()=>{throw new Error(marker);},'json',25000,v=>v));
  assert.equal(d.code,'configuration_missing');assert.ok(!JSON.stringify(f.records).includes(marker));
});
test('diagnostics: HTTP 200 HTML is an invalid JSON result, not an HTTP or zero-rain success',async()=>{
  const f=fixtures(async()=>new Response('<html>'+marker+'</html>',{headers:{'Content-Type':'text/html'}}));
  const d=await failure(f.client.read('weather','observation',secretUrl,'json',25000,v=>v));
  assert.equal(d.code,'invalid_json');assert.equal(d.stage,'decode');assert.equal(d.httpStatus,200);assert.equal(d.responseKind,'html');
  assert.ok(!JSON.stringify(f.records).includes(marker));
});
test('diagnostics: response body timeout is distinguishable from header/connect timeout',async()=>{
  const server=createServer((_q,r)=>{r.writeHead(200,{'Content-Type':'application/json'});r.write('{');});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const f=fixtures(fetch),url=()=>new URL('http://127.0.0.1:'+(server.address() as any).port);
    const d=await failure(f.client.read('weather','observation',url,'json',500,v=>v));
    assert.equal(d.code,'timeout');assert.equal(d.stage,'body');assert.equal(d.httpStatus,200);
  }finally{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}
});
test('diagnostics: provider resultCode is recorded separately from HTTP 200',async()=>{
  const f=fixtures(async input=>Response.json(envelope(isForecast(input)?[forecast()]:[observation()],isForecast(input)?'00':'03')));
  const d=await failure(f.feeds.weather({lat:34.88,lng:128.62}));
  assert.equal(d.code,'api_result');assert.equal(d.resultCode,'03');assert.equal(d.httpStatus,200);assert.equal(d.operation,'observation');
});
test('diagnostics: forecast failure is retained while valid observed rainfall remains usable',async()=>{
  const f=fixtures(async input=>isForecast(input)?new Response(marker,{status:503}):Response.json(envelope([observation()])));
  const value=await f.feeds.weather({lat:34.88,lng:128.62});
  assert.equal(value.currentRainfall,0);assert.equal(value.expectedRainfall1h,null);
  assert.equal(value.diagnostics.find(d=>d.operation==='forecast')?.code,'http_error');
  assert.equal(value.diagnostics.find(d=>d.operation==='forecast')?.httpStatus,503);
  assert.ok(!JSON.stringify(value).includes(marker));
});
test('diagnostics: semantic forecast gaps are partial results rather than invented dry forecasts',async()=>{
  const f=fixtures(async input=>Response.json(envelope(isForecast(input)?[]:[observation()])));
  const value=await f.feeds.weather({lat:34.88,lng:128.62});
  assert.equal(value.expectedRainfall1h,null);assert.equal(value.diagnostics[1].outcome,'partial');assert.equal(value.diagnostics[1].code,'forecast_unavailable');
});
for(const rows of [[],[{...observation(),obsrValue:'-999'}]])test(`diagnostics: missing or invalid RN1 has a validation category ${rows.length}`,async()=>{
  const f=fixtures(async input=>Response.json(envelope(isForecast(input)?[forecast()]:rows)));
  const d=await failure(f.feeds.weather({lat:34.88,lng:128.62}));
  assert.equal(d.stage,'validation');assert.equal(d.code,rows.length?'invalid_observation':'missing_observation');
});
test('diagnostics: successful weather keeps original timestamps and records both operations',async()=>{
  const f=fixtures(async input=>Response.json(envelope(isForecast(input)?[forecast()]:[observation()])));
  const value=await f.feeds.weather({lat:34.88,lng:128.62});
  assert.equal(value.observedAt,'2026-10-17T06:00:00.000Z');assert.equal(value.expectedRainfall1h,0);
  assert.equal(f.records.length,2);assert.ok(f.records.every(d=>d.outcome==='success'&&d.code==='ok'));
});
test('diagnostics: radar transport success is not silently claimed to contain a grid',async()=>{
  const f=fixtures(async()=>new Response(new Uint8Array(),{headers:{'Content-Type':'application/octet-stream'}}));
  const value=await f.feeds.radar();assert.equal(value.connected,true);assert.equal(value.dataAvailable,false);
  assert.equal(value.diagnostics[0].outcome,'partial');assert.equal(value.diagnostics[0].code,'no_grid');
});
test('diagnostics: valid radar binary remains available and bytes are counted, not stored',async()=>{
  const f=fixtures(async()=>new Response(new Uint8Array([2,0,2,0,0,0,0,0,0,0,0,0]),{headers:{'Content-Type':'application/octet-stream'}}));
  const value=await f.feeds.radar();assert.equal(value.dataAvailable,true);assert.equal(value.width,2);assert.equal(value.height,2);
  assert.equal(f.records[0].byteCount,12);assert.equal(f.records[0].code,'ok');assert.ok(!Object.hasOwn(f.records[0],'body'));
});
test('diagnostics: source deadline has its own category and never records coordinates',()=>{
  const d=sourceDeadlineDiagnostic(new LiveSourceDeadline('weather',30000),now)!;
  assert.equal(d.stage,'source_deadline');assert.equal(d.elapsedMs,30000);assert.equal(d.source,'weather');
  assert.equal(sourceDeadlineDiagnostic(new LiveSourceDeadline('river',30000),now),undefined);
});
test('diagnostics: explicit field projection drops secrets and attacker-controlled diagnostic text',()=>{
  const d=sourceDeadlineDiagnostic(new LiveSourceDeadline('radar',45000),now)!;
  const safe=safeDiagnostic({...d,message:marker,url:secretUrl().href,lat:34.8806,cause:{key:marker},networkCode:marker,resultCode:marker});
  assert.ok(safe);assert.ok(!JSON.stringify(safe).includes(marker));assert.ok(!Object.hasOwn(safe!,'lat'));
  assert.equal(safeDiagnostic({...d,code:marker}),undefined);assert.equal(safeDiagnostic({...d,requestId:marker}),undefined);
});
test('diagnostics: private journal rotates with a fixed bound and persists only projected fields',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rainpath-diagnostics-'));
  try{
    const journal=new DiagnosticJournal(dir,700,()=>{}),d=sourceDeadlineDiagnostic(new LiveSourceDeadline('weather',30000),now)!;
    for(let i=0;i<10;i++)assert.equal(await journal.record({...d,message:marker} as any),true);
    const files=await readdir(dir);assert.ok(files.length<=3);assert.ok(files.includes('events.jsonl'));
    for(const name of files){const text=await readFile(join(dir,name),'utf8');assert.ok(!text.includes(marker));assert.ok(Buffer.byteLength(text)<=700);for(const line of text.trim().split('\n'))assert.equal(JSON.parse(line).code,'source_deadline');}
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('diagnostics: unavailable telemetry cannot turn valid observations into failed or zero data',async()=>{
  const client=new DiagnosticClient(async()=>{},async()=>{throw new Error(marker);},async()=>Response.json({value:7}),()=>now);
  const result=await client.read('weather','observation',secretUrl,'json',25000,v=>v.value);assert.equal(result.value,7);
});
test('diagnostics: journal persistence failure returns false without echoing an exception',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rainpath-diagnostics-bad-'));let warnings=0;
  try{
    const path=join(dir,'not-a-directory');await writeFile(path,marker);
    const journal=new DiagnosticJournal(path,700,()=>{warnings++;});
    assert.equal(await journal.record(sourceDeadlineDiagnostic(new LiveSourceDeadline('weather',30000),now)!),false);assert.equal(warnings,1);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('diagnostics: observation, forecast and radar each reserve once without hidden retries',async()=>{
  const reservations:string[]=[],records:ProviderDiagnostic[]=[];let calls=0;
  const client=new DiagnosticClient(async source=>{reservations.push(source);},d=>{records.push(d);},async input=>{
    calls++;if(new URL(String(input)).pathname.endsWith('/nph-rdr_cmp1_api'))return new Response('synthetic error',{status:503});
    return Response.json(envelope(isForecast(input)?[forecast()]:[observation()]));
  },()=>now);
  const feeds=new WeatherFeeds(client,{weatherKey:()=>marker,radarKey:()=>marker,grid:()=>({nx:92,ny:69}),base:c=>({baseDate:'20261017',baseTime:c===45?'1400':'1500'}),clock:()=>now});
  assert.equal((await feeds.weather({lat:34.88,lng:128.62})).currentRainfall,0);
  assert.equal((await failure(feeds.radar())).httpStatus,503);
  assert.deepEqual(reservations,['weather','weather','radar']);assert.equal(calls,3);assert.equal(records.length,3);
});
