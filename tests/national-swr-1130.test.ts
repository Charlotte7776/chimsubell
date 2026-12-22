// 11-30 운영 측정: 기상청 특보 API가 40초×2 시간 초과로 실패하는 동안 전국 화면이 2분마다 80초 멈췄다.
// 한 번이라도 결과가 있으면 지난 결과를 바로 돌려주고 갱신은 뒤에서 해야 한다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NationalLiveFeed} from '../src/server/nationalLive';

const STATIONS=`#START7777
  294  128.60459000   34.88818000 41211210     44.83     10.00 4111 159 거제                 ----                 11H20403 4831010800  153 경상남도 거제시 장평동
#7777END`;
const HOURLY=`#START7777
202611011700   294  60  60   48.4   0   31.0 -60   35.5  -3  60    9.1 -48  60
#7777END`;
const now=Date.parse('2026-11-01T08:40:00Z');

test('expired rain cache answers at once and refreshes in the background', async()=>{
 let clock=now,slow=false,calls=0;
 const fetcher=(async(url:URL|string)=>{const u=String(url);calls++;
  if(slow)await new Promise(r=>setTimeout(r,300));
  return new Response(Buffer.from(u.includes('stn_inf')?STATIONS:HOURLY),{status:200});}) as typeof fetch;
 const feed=new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>clock,minStations:1});
 assert.equal((await feed.readRain()).districts.length,1);
 clock+=11*60_000;slow=true;const before=calls;
 const t=Date.now();const r=await feed.readRain();
 assert.ok(Date.now()-t<150,'must not wait for the slow refresh');
 assert.equal(r.districts.length,1,'last good data is shown');
 await new Promise(r=>setTimeout(r,500));
 assert.ok(calls>before,'a background refresh was started');
});

test('warnings that only ever failed do not block again after the hold period', async()=>{
 let clock=now,calls=0;
 const fetcher=(async()=>{calls++;await new Promise(r=>setTimeout(r,300));return new Response('bad',{status:504});}) as typeof fetch;
 const feed=new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>clock,minStations:1});
 assert.equal((await feed.readWarnings()).state,'error');
 clock+=3*60_000; // failure hold (2분) 지난 뒤
 const t=Date.now();const w=await feed.readWarnings();
 assert.ok(Date.now()-t<150,'second read answers at once');
 assert.equal(w.state,'error');assert.match(w.message,/다시 받는 중/);
 await new Promise(r=>setTimeout(r,800));
});
