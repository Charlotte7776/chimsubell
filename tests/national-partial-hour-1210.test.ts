// 12-10 운영 관측: 20:07에 새 정시(20시) 자료가 1지점만 들어왔는데 '정상 수신'으로 10분 동안 써서 전국 지도가 비었다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NationalLiveFeed,isPartialHour} from '../src/server/nationalLive';

const IDS=['294','295','296','297'];
const STATIONS=`#START7777
${IDS.map(id=>`  ${id}  128.60459000   34.88818000 41211210     44.83     10.00 4111 159 거제                 ----                 11H20403 4831010800  153 경상남도 거제시 장평동`).join('\n')}
#7777END`;
const hourly=(stamp:string,ids:string[])=>`#START7777
${ids.map(id=>`${stamp}   ${id}  60  60   48.4   0   31.0 -60   35.5  -3  60    9.1 -48  60`).join('\n')}
#7777END`;
const H17='202611011700',H18='202611011800';
const iso=(s:string)=>new Date(s).toISOString();

function setup(start:string){
 const s={clock:Date.parse(start),latest:hourly(H17,IDS),prev:hourly(H17,IDS) as string|null,tms:[] as string[],calls:0};
 const fetcher=(async(input:URL|string)=>{const u=new URL(String(input));
  if(u.pathname.includes('stn_inf'))return new Response(Buffer.from(STATIONS));
  s.calls++;const tm=u.searchParams.get('tm');if(tm){s.tms.push(tm);return s.prev===null?new Response('',{status:503}):new Response(Buffer.from(s.prev));}
  return new Response(Buffer.from(s.latest));}) as typeof fetch;
 return {s,feed:new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>s.clock,minStations:1})};
}
const settle=()=>new Promise(r=>setTimeout(r,30));

test('half of the station list is the line between a partial and a complete hour',()=>{
 const st=Array.from({length:746},()=>({})) as never[],rows=(n:number)=>Array.from({length:n},()=>({})) as never[];
 assert.equal(isPartialHour(st,rows(1)),true);assert.equal(isPartialHour(st,rows(372)),true);
 assert.equal(isPartialHour(st,rows(373)),false);assert.equal(isPartialHour(st,rows(732)),false);
});

test('a one-station new hour keeps the last full hour and retries after two minutes',async()=>{
 const {s,feed}=setup('2026-11-01T17:55:00+09:00');
 assert.equal((await feed.readRain()).stationCount,4);
 s.clock=Date.parse('2026-11-01T18:07:00+09:00');s.latest=hourly(H18,['294']);
 await feed.readRain();await settle();
 const kept=await feed.readRain();
 assert.equal(kept.stationCount,4);assert.equal(kept.observedAt,iso('2026-11-01T17:00:00+09:00'));assert.equal(kept.state,'received');
 assert.match(kept.message,/일부만/);assert.deepEqual(s.tms,[],'the kept hour needs no extra request');
 const before=s.calls;s.clock+=60_000;await feed.readRain();await settle();assert.equal(s.calls,before,'no request inside the two-minute hold');
 s.clock+=70_000;s.latest=hourly(H18,IDS);await feed.readRain();await settle();
 const full=await feed.readRain();
 assert.equal(full.stationCount,4);assert.equal(full.observedAt,iso('2026-11-01T18:00:00+09:00'));assert.doesNotMatch(full.message,/일부만/);
});

test('right after a restart a partial hour falls back to the hour before it',async()=>{
 const {s,feed}=setup('2026-11-01T18:07:00+09:00');s.latest=hourly(H18,['294']);
 const rain=await feed.readRain();
 assert.deepEqual(s.tms,[H17]);assert.equal(rain.stationCount,4);assert.equal(rain.observedAt,iso('2026-11-01T17:00:00+09:00'));
 s.clock+=130_000;s.latest=hourly(H18,IDS);await feed.readRain();await settle();
 assert.equal((await feed.readRain()).observedAt,iso('2026-11-01T18:00:00+09:00'));
});

test('when the hour before is also unavailable the partial rows are still shown, not an error',async()=>{
 const {s,feed}=setup('2026-11-01T18:07:00+09:00');s.latest=hourly(H18,['294']);s.prev=null;
 const rain=await feed.readRain();
 assert.equal(rain.state,'received');assert.equal(rain.stationCount,1);
});
