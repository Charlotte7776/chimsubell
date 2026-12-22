import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {referenceWaterStatus,riverReferenceLabel} from '../src/domain/river';
import {verifyThresholds} from '../src/domain/riverVerification';
import {assessRisk} from '../src/domain/risk';
import {riverObservationLabel,homeDisclosure} from '../src/domain/homePresentation';
import {RiverEvidenceView} from '../src/components/RiverEvidence';
import {verifiedRiverBasins} from '../src/server/riverBasins';
import {publicChartThresholds,kstRiverSlot} from '../src/server/riverProvider';
import type {LiveRiver} from '../src/types';

// Thresholds sourced from the 2026-10-21 official Dokbong snapshot. All water
// readings, timestamps and queries below are synthetic, not live observations.
const t={attention:2,warning:2.4,alarm:2.7,severe:3.07};
const raw={attwl:2,wrnwl:2.4,almwl:2.7,srswl:3.07};
const now=Date.parse('2026-10-21T03:00:00Z'),at=new Date(now).toISOString();
const river=(wl:number):LiveRiver=>({ok:true,stationCode:'2503635',stationName:'합성 독봉교',waterLevel:wl,
 observedAt:at,distanceKm:1,...verifyThresholds(raw,wl),basinMatched:false,
 basinVerification:{status:'unverified',reason:'집수구역 미확보'}});
const risk=(r:LiveRiver)=>assessRisk({river:r,weather:{ok:true,observedAt:at,currentRainfall:0,
 expectedRainfall1h:0,forecastAt:new Date(now+3600000).toISOString()},traffic:{ok:true,fetchedAt:at,items:[]}},now);

test('Dokbong exact official lower-inclusive upper-exclusive reference boundaries',()=>{
 for(const [wl,status] of [[1.999999,'안전'],[2,'관심'],[2.000001,'관심'],[2.18,'관심'],[2.399999,'관심'],
  [2.4,'주의'],[2.400001,'주의'],[2.699999,'주의'],[2.7,'경계'],[3.069999,'경계'],[3.07,'위험']] as const){
  assert.equal(referenceWaterStatus(wl,t),status,`raw ${wl}`);
  assert.equal(verifyThresholds(raw,wl).status,status);
 }
});
test('no hardcoded Dokbong attention threshold is used for another station',()=>{
 const other={attention:5,warning:6,alarm:7,severe:8};
 assert.equal(referenceWaterStatus(2.18,other),'안전');assert.equal(referenceWaterStatus(5,other),'관심');
});
test('missing attention never falls back to zero or a made-up national threshold',()=>{
 for(const attwl of [undefined,null,'',0,'-',Infinity]){
  const result=verifyThresholds({...raw,attwl},2.18);
  assert.equal(result.thresholdAvailable,false);assert.equal(result.thresholdValidation,'missing');
  assert.equal(result.status,undefined);
 }
});
test('equal or inverted attention threshold fails closed',()=>{
 for(const attwl of [2.4,3]){
  const result=verifyThresholds({...raw,attwl},2.18);
  assert.equal(result.thresholdValidation,'invalid-order');assert.equal(result.status,undefined);
 }
});
test('null, nonfinite or runtime-missing thresholds never imply below-attention safety',()=>{
 for(const wl of [null,NaN,Infinity])assert.equal(referenceWaterStatus(wl,t),undefined);
 assert.equal(referenceWaterStatus(1.5,{...t,attention:undefined} as any),undefined);
});
test('attention remains shown even when hydrologic scope is unverified',()=>{
 assert.equal(riverObservationLabel('관심',false),'기준수위 관심 · 지역 판단 제외');
 assert.equal(riverObservationLabel('관심',true),'기준수위 관심');
 assert.equal(riverObservationLabel('관심',false,true),'시연 · 기준수위 관심');
});
test('below-attention and severe presentation are reference labels, never safe or an issued alert',()=>{
 assert.equal(riverReferenceLabel('안전'),'관심 기준 미만');
 assert.equal(riverReferenceLabel('위험'),'기준수위 심각');
 assert.equal(riverReferenceLabel(undefined),'기준수위 미확인');
});
test('all stages remain excluded with no station catchment and coverage is not inflated',()=>{
 assert.equal(verifiedRiverBasins.length,0);
 for(const stage of [1.99,2,2.18,2.39,2.4,2.7,3.07]){
  const result=risk(river(stage)),factor=result.factors!.find(x=>x.id==='river')!;
  assert.equal(factor.available,false);assert.equal(factor.score,null);assert.equal(result.coverage,80);
 }
});
test('attention does not silently acquire an arbitrary numeric risk contribution',()=>{
 const result=risk({...river(2.18),basinMatched:true});
 assert.equal(result.factors!.find(x=>x.id==='river')!.score,null);
 assert.match(result.factors!.find(x=>x.id==='river')!.detail,/정량 점수는 미산정/);
});
test('attention score-policy exclusion is not mislabeled as missing catchment in a matched fixture',()=>{
 const r={...river(2.18),basinMatched:true,basinVerification:{status:'matched' as const,reason:'합성'}};
 const disclosure=homeDisclosure({risk:risk(r),snapshot:{river:r} as any,now});
 assert.ok(disclosure.badges.includes('수위 관심 · 정량 점수 미산정'));
 assert.ok(!disclosure.badges.includes('수위 적용 범위 미확인'));
});
test('reviewed-basin control retains previous higher-stage scoring, without registering evidence',()=>{
 const result=risk({...river(2.4),basinMatched:true});
 assert.equal(result.factors!.find(x=>x.id==='river')!.score,40);
 assert.equal(verifiedRiverBasins.length,0);
});
test('shared app and dashboard evidence includes attention source value and exclusion disclosure',()=>{
 const html=renderToStaticMarkup(React.createElement(RiverEvidenceView,{river:river(2.18),now}));
 for(const word of ['기준수위 관심','관심 ATTWL','위험점수에서 제외','공식 홍수특보','참고 상태'])assert.ok(html.includes(word),word);
 assert.match(html,/관심 ATTWL<strong>2(?:\.0+)?m<\/strong>/);
 assert.match(html,/주의 WRNWL<strong>2\.4(?:0)?m<\/strong>/);
 assert.ok(!html.includes('<strong>안전</strong>'));
});
test('stale and offline evidence never displays attention as a current observation stage',()=>{
 for(const props of [{now:now+61*60000},{now,offline:true}]){
  const html=renderToStaticMarkup(React.createElement(RiverEvidenceView,{river:river(2.18),...props}));
  assert.ok(html.includes('최신 단계 미확인'));assert.ok(!html.includes('<strong>기준수위 관심</strong>'));
 }
});
test('official chart cannot verify criteria without an original constant attention series',()=>{
 const start=kstRiverSlot(now-80*60000),end=kstRiverSlot(now-20*60000);
 const times=Array.from({length:7},(_,i)=>kstRiverSlot(now-80*60000+i*600000));
 const chart:any={info:{wlobscd:'2503635',sdt:start,edt:end},chart:{
  timeList:times.map(s=>`${s.slice(6,8)} ${s.slice(8,10)}:${s.slice(10,12)}`),wlList:times.map(()=>2.18),
  attList:times.map(()=>2),wrnList:times.map(()=>2.4),almList:times.map(()=>2.7),srsList:times.map(()=>3.07)}};
 const sample={wlobscd:'2503635',ymdhm:end,wl:2.18};
 assert.deepEqual(publicChartThresholds(chart,'2503635',start,end,sample),raw);
 chart.chart.attList.fill(null);assert.throws(()=>publicChartThresholds(chart,'2503635',start,end,sample));
});
