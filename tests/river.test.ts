import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RiverProvider, RIVER_POLICY, latestPublicMeasurement, nearestRiverStation, kstRiverSlot, isRiverTransportFailure, publicChartThresholds } from '../src/server/riverProvider';
import { riverNumber, riverCoordinate, riverObservationTime, verifyThresholds, verifyBasin, type BasinEvidence } from '../src/domain/riverVerification';
import { assessRisk } from '../src/domain/risk';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RiverEvidenceView } from '../src/components/RiverEvidence';
import { homeDisclosure } from '../src/domain/homePresentation';

const now = Date.parse('2026-10-14T14:40:00+09:00');
const location = { lat:34.8806, lng:128.6211 };
const station = { wlobscd:'2503635', obsnm:'거제시(독봉교)', lat:'34.87722222222222', lon:'128.63333333333333', addr:'경상남도 거제시 상동동', rvnm:'고현천', attwl:'2.0', wrnwl:'2.4', almwl:'2.7', srswl:'3.07' };
const publicStation = { ...station, srswl:'2.4' }; // Reproduces the actually observed non-monotonic public metadata.
const start = kstRiverSlot(now-80*60000), end = kstRiverSlot(now-20*60000);
const measurement = () => ({ wlobscd:'2503635', ymdhm:end, wl:1.35, wldpyn:'Y', wloffchk:'0' });
const series = () => ({ info:{wlobscd:'2503635',sdt:start,edt:end}, table:[measurement()] });
// Explicit test fixture reproducing the verified official graph reference values.
const chart = () => {
  const times = Array.from({length:7},(_,i)=>kstRiverSlot(now-80*60000+i*600000));
  return {info:{wlobscd:'2503635',sdt:start,edt:end,attwl:0,srswl:0,pfh:'99'},chart:{
    timeList:times.map(at=>`${at.slice(6,8)} ${at.slice(8,10)}:${at.slice(10,12)}`),
    wlList:times.map(()=>1.35),attList:times.map(()=>2),wrnList:times.map(()=>2.4),almList:times.map(()=>2.7),srsList:times.map(()=>3.07),
  }};
};
const timeout = () => new DOMException('test-only timeout','TimeoutError');
function publicReader(calls:string[], failure?: unknown) {
  return async (url:URL, options?:RequestInit) => {
    calls.push(url.hostname+url.pathname.replace(/\/[A-Z0-9-]{20,}\//i,'/[redacted]/'));
    if(url.hostname==='api.hrfco.go.kr') throw failure ?? timeout();
    if(url.pathname.endsWith('rthdlatLonList.do')) return [publicStation];
    if(url.pathname.endsWith('wlPopupChart.do')) return chart();
    assert.equal(url.pathname,'/servlet/wlPopupData.do');
    const body = new URLSearchParams(String(options?.body));
    assert.equal(body.get('type'),'10M');assert.equal(body.get('wlobscd'),'2503635');
    assert.equal(body.get('sdt'),start);assert.equal(body.get('edt'),end);
    return series();
  };
}
// Deliberately synthetic geometry used only to test membership logic. NOT a Geoje catchment.
const basin = (): BasinEvidence => ({ stationCode:'2503635',riverName:'고현천',basinId:'unit-test-only',
  verification:'confirmed',geometryRole:'station-catchment',sourceUrl:'https://www.geoje.go.kr/unit-test-only',
  verifiedAt:'2026-10-13T00:00:00Z',validFrom:'2026-01-01T00:00:00Z',validUntil:'2027-01-01T00:00:00Z',
  geometry:{type:'Polygon',coordinates:[[[128.60,34.86],[128.65,34.86],[128.65,34.90],[128.60,34.90],[128.60,34.86]]] } });
const identity = {stationCode:'2503635',riverName:'고현천',coordinates:{lat:34.87722222222222,lng:128.63333333333333}};

test('river numeric null, blank, sentinel and non-numeric values never become zero',()=>{
  for(const value of [null,undefined,'',' ','-','NaN','1m',true,{},Infinity])assert.equal(riverNumber(value),null);
  assert.equal(riverNumber(' 0 '),0);assert.equal(riverNumber('-0.25'),-.25);
});
test('river coordinates accept provider DMS and decimal but reject invalid seconds',()=>{
  assert.ok(Math.abs(riverCoordinate('34-52-38 ')!-identity.coordinates.lat)<1e-9);
  assert.equal(riverCoordinate('128-38-00'),identity.coordinates.lng);
  assert.equal(riverCoordinate('128-38-60'),null);assert.equal(riverCoordinate('128-61-00'),null);
});
test('river timestamp rejects calendar rollover, hour overflow and omitted timezone format',()=>{
  assert.equal(riverObservationTime('202610141320'),'2026-10-14T13:20:00+09:00');
  for(const value of ['202602301320','202610142460','202613011320','2026101413','2026-10-14'])assert.equal(riverObservationTime(value),null);
});
test('river criteria are verified only when all required original levels are ordered',()=>{
  const good=verifyThresholds(station,2.8);assert.equal(good.thresholdValidation,'verified');assert.equal(good.status,'경계');
  const bad=verifyThresholds(publicStation,1.35);assert.equal(bad.thresholdValidation,'invalid-order');assert.equal(bad.status,undefined);
  assert.equal(bad.thresholds.severe,2.4);assert.equal(bad.thresholdAvailable,false);
});
test('missing severe criterion is not substituted by PFH or another original criterion',()=>{
  const value=verifyThresholds({...station,srswl:'0',pfh:'3.07'},1.35);
  assert.equal(value.thresholdValidation,'missing');assert.equal(value.status,undefined);assert.equal(value.thresholds.severe,0);
});
test('nearby station without official catchment stays basin unverified',()=>{
  assert.equal(verifyBasin(location,identity,[],now).status,'unverified');
});
test('reviewed synthetic basin fixture requires both station identity and spatial membership',()=>{
  assert.equal(verifyBasin(location,identity,[basin()],now).status,'matched');
  assert.equal(verifyBasin({...location,lng:128.7},identity,[basin()],now).status,'outside');
  assert.equal(verifyBasin(location,{...identity,riverName:'다른 하천'},[basin()],now).status,'invalid');
});
test('basin administrative bounds, expired evidence and credentials in source cannot authorize scoring',()=>{
  const variants=[{...basin(),geometryRole:'administrative-boundary'}, {...basin(),validUntil:'2026-10-01T00:00:00Z'}, {...basin(),sourceUrl:'https://www.geoje.go.kr/file?serviceKey=unit-test'}, {...basin(),verifiedAt:'2026-11-01T00:00:00Z'}];
  for(const value of variants)assert.equal(verifyBasin(location,identity,[value as BasinEvidence],now).status,'invalid');
});
test('basin hole and exact boundary do not match the query point',()=>{
  const hole=basin();hole.geometry={type:'Polygon',coordinates:[(basin().geometry as any).coordinates[0],[[128.619,34.879],[128.622,34.879],[128.622,34.882],[128.619,34.882],[128.619,34.879]]]};
  assert.equal(verifyBasin(location,identity,[hole],now).status,'outside');
  assert.equal(verifyBasin({...location,lng:128.6},identity,[basin()],now).status,'outside');
});
test('nearest river station never substitutes a distant or invalid-coordinate station',()=>{
  assert.equal(nearestRiverStation([station],location).row.wlobscd,'2503635');
  assert.throws(()=>nearestRiverStation([station],{lat:36.6424,lng:127.489}),/10km/);
  assert.throws(()=>nearestRiverStation([{...station,lon:'34.8',lat:'128.6'}],location),/10km/);
});
test('public source uses newest real table sample, not list metadata or EL.m',()=>{
  const payload=series();payload.table.push({...measurement(),ymdhm:kstRiverSlot(now-30*60000),wl:5});
  assert.equal(latestPublicMeasurement(payload,'2503635',start,end).wl,1.35);
});
test('public source missing latest sample is not replaced with previous valid sample',()=>{
  const payload:any=series();payload.table[0].wl=null;payload.table.push({...measurement(),ymdhm:kstRiverSlot(now-30*60000),wl:5});
  assert.throws(()=>latestPublicMeasurement(payload,'2503635',start,end),/이전 수위로 대체하지/);
});
test('public source unpublished or offline latest data are rejected',()=>{
  for(const override of [{wldpyn:'N'},{wloffchk:'1'}]){
    const payload=series();Object.assign(payload.table[0],override);
    assert.throws(()=>latestPublicMeasurement(payload,'2503635',start,end),/점검 상태/);
  }
});
test('public source station/time/duplicate inconsistencies fail closed',()=>{
  const variants:any[]=[{...series(),info:{...series().info,wlobscd:'2503640'}},{...series(),table:[{...measurement(),ymdhm:'202602301320'}]}, {...series(),table:[measurement(),measurement()]},{...series(),table:[{...measurement(),ymdhm:kstRiverSlot(now+60000)}]}];
  for(const payload of variants)assert.throws(()=>latestPublicMeasurement(payload,'2503635',start,end));
});
test('river primary normalizes its own station metadata and timestamp without fallback',async()=>{
  const calls:string[]=[];
  const provider=new RiverProvider(async url=>{calls.push(url.hostname);return{content:url.pathname.endsWith('info.json')?[station]:[{...measurement(),wl:'1.35'}]};},()=> 'UNIT-TEST-KEY',[],()=>now);
  const result=await provider.fetch(location);assert.equal(result.transport,'standard-api');assert.equal(result.thresholdAvailable,true);assert.equal(result.basinMatched,false);assert.equal(result.waterLevel,1.35);assert.equal(calls.length,2);
});
test('river transport failure falls back to official HTTPS without transmitting key or user location',async()=>{
  const calls:string[]=[];
  const reader=publicReader(calls);const provider=new RiverProvider(async(url,options,timeoutMs)=>{
    if(url.hostname!=='api.hrfco.go.kr'){assert.doesNotMatch(url.toString()+String(options?.body),/UNIT-TEST-KEY|34\.8806|128\.6211/);assert.equal(url.protocol,'https:');}
    return reader(url,options);
  },()=> 'UNIT-TEST-KEY',[],()=>now);
  const result=await provider.fetch(location);assert.equal(result.transport,'nakdong-public');assert.equal(result.waterLevel,1.35);
  assert.equal(result.riverName,'고현천');assert.equal(result.thresholdValidation,'verified');assert.equal(result.basinMatched,false);
  assert.equal(result.thresholds?.severe,3.07);assert.equal(result.thresholdEvidence?.originalMapThresholds?.severe,2.4);
  assert.equal(result.thresholdEvidence?.source,'nakdong-public-chart');
  assert.equal(result.observedAt,riverObservationTime(end));assert.equal(calls.length,4);
});
test('river cooldown and shared caches prevent repeated failed requests and public polling bursts',async()=>{
  const calls:string[]=[];const provider=new RiverProvider(publicReader(calls),()=> 'UNIT-TEST-KEY',[],()=>now);
  await Promise.all([provider.fetch(location),provider.fetch(location),provider.fetch(location)]);
  assert.equal(calls.filter(value=>value.startsWith('api.hrfco.go.kr')).length,1);
  assert.equal(calls.length,4);await provider.fetch(location);assert.equal(calls.length,4);
});
test('river primary retries after cooldown and can recover to the standard source',async()=>{
  let time=now,recovered=false;const calls:string[]=[];
  const reader=publicReader(calls);
  const provider=new RiverProvider(async(url,options)=>{
    if(recovered&&url.hostname==='api.hrfco.go.kr')return{content:url.pathname.endsWith('info.json')?[station]:[measurement()]};
    return reader(url,options);
  },()=> 'UNIT-TEST-KEY',[],()=>time);
  assert.equal((await provider.fetch(location)).transport,'nakdong-public');
  time+=RIVER_POLICY.circuitMs+1;recovered=true;
  assert.equal((await provider.fetch(location)).transport,'standard-api');
});
test('river auth, provider data errors and budget denial do not trigger fallback',async()=>{
  for(const error of [new Error('인증키 오류'),new Error('daily cap'),new SyntaxError('JSON parse')]){
    const calls:string[]=[];const provider=new RiverProvider(publicReader(calls,error),()=> 'UNIT-TEST-KEY',[],()=>now);
    await assert.rejects(()=>provider.fetch(location));assert.equal(calls.length,1);
  }
  assert.equal(isRiverTransportFailure(timeout()),true);assert.equal(isRiverTransportFailure(new Error('denied')),false);
});
test('river missing configured key causes no external request',async()=>{
  let calls=0;const provider=new RiverProvider(async()=>{calls++;return{};},()=>{throw new Error('키 미설정');});
  await assert.rejects(()=>provider.fetch(location));assert.equal(calls,0);
});
test('receiving water with invalid criteria and no catchment does not raise coverage or imply safety',()=>{
  const at=new Date(now).toISOString();
  const analysis=assessRisk({weather:{ok:true,observedAt:at,currentRainfall:0,expectedRainfall1h:0,forecastAt:new Date(now+3600000).toISOString()},
    traffic:{ok:true,fetchedAt:at,items:[]},river:{ok:true,observedAt:riverObservationTime(end)!,waterLevel:1.35,...verifyThresholds(publicStation,1.35),basinMatched:false}},now);
  assert.equal(analysis.coverage,80);assert.equal(analysis.factors!.find(f=>f.id==='river')!.available,false);
});
test('river UI discloses actual fallback, original levels, time and unverified basin',async()=>{
  const result=await new RiverProvider(publicReader([]),()=> 'UNIT-TEST-KEY',[],()=>now).fetch(location);
  const river={ok:true,...result};
  const html=renderToStaticMarkup(React.createElement(RiverEvidenceView,{river,now}));
  assert.match(html,/고현천/);assert.match(html,/2503635/);assert.match(html,/대체 수신/);
  assert.match(html,/원본 기준값 확인/);assert.match(html,/지도 목록과 상세 그래프/);assert.match(html,/3.07/);assert.match(html,/동일 유역을 의미하지/);assert.match(html,/침수 깊이가 아닙니다/);
  assert.doesNotMatch(html,/UNIT-TEST-KEY/);
});
test('river home badges distinguish receipt from criteria and basin applicability',()=>{
  const river={ok:true,waterLevel:1.35,observedAt:riverObservationTime(end)!,thresholdValidation:'invalid-order' as const,basinMatched:false,basinVerification:{status:'unverified' as const,reason:'시험'}};
  const disclosure=homeDisclosure({risk:{score:0,level:'낮음',reason:'시험',factors:[{id:'river',available:false} as any]},snapshot:{river} as any,now});
  assert.ok(disclosure.badges.includes('수위 기준 불일치'));assert.ok(disclosure.badges.includes('수위 유역 미확인'));assert.ok(!disclosure.badges.includes('수위 미수신'));
});
test('primary criteria alone cannot authorize a basin, but reviewed basin works without API river-name field',()=>{
  assert.equal(verifyBasin(location,{...identity,riverName:undefined},[basin()],now).status,'matched');
  assert.equal(verifyBasin(location,identity,[],now).status,'unverified');
});
