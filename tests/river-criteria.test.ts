import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RiverProvider, publicChartThresholds, kstRiverSlot } from '../src/server/riverProvider';
import { assessRisk } from '../src/domain/risk';
import { verifyBasin, type BasinEvidence } from '../src/domain/riverVerification';
import { homeDisclosure } from '../src/domain/homePresentation';
import { riverApplicabilityLabel } from '../src/domain/river';
import { verifiedRiverBasins, riverBasinReviewNotes } from '../src/server/riverBasins';

const now=Date.parse('2026-10-14T16:00:00+09:00');
const start=kstRiverSlot(now-80*60000),end=kstRiverSlot(now-20*60000);
const location={lat:34.8806,lng:128.6211};
const code='2503635';
const station={wlobscd:code,obsnm:'거제시(독봉교)',rvnm:'고현천',lat:'34.87722222222222',lon:'128.63333333333333',fbscd:'63',attwl:2.4,wrnwl:2.4,almwl:2.7,srswl:2.4,pfh:99};
const measurement={wlobscd:code,ymdhm:end,wl:1.35,wldpyn:'Y',wloffchk:'0'};
const graph=()=>({info:{wlobscd:code,sdt:start,edt:end,srswl:0,pfh:99},chart:{
  timeList:Array.from({length:7},(_,i)=>{const t=kstRiverSlot(now-80*60000+i*600000);return `${t.slice(6,8)} ${t.slice(8,10)}:${t.slice(10,12)}`;}),
  wlList:Array(7).fill(1.35),attList:Array(7).fill(2),wrnList:Array(7).fill(2.4),almList:Array(7).fill(2.7),srsList:Array(7).fill(3.07),
}});
const getThresholds=(payload:any, sample:any=measurement)=>publicChartThresholds(payload,code,start,end,sample);
const provider=(payload:unknown,fail=false,basins:BasinEvidence[]=[],stationRow=station)=>new RiverProvider(async url=>{
  if(url.hostname==='api.hrfco.go.kr')throw new DOMException('Test timeout','TimeoutError');
  if(url.pathname.endsWith('rthdlatLonList.do'))return [stationRow];
  if(url.pathname.endsWith('wlPopupData.do'))return {info:{wlobscd:code,sdt:start,edt:end},table:[measurement]};
  if(fail)throw new Error('Test chart unavailable');
  return payload;
},()=> 'UNIT-TEST-ONLY',basins,()=>now);
const risk=(river:any)=>assessRisk({river:{ok:true,...river},weather:{ok:true,currentRainfall:0,expectedRainfall1h:0,observedAt:new Date(now).toISOString(),forecastAt:new Date(now+3600000).toISOString()},traffic:{ok:true,fetchedAt:new Date(now).toISOString(),items:[]}},now);
// This invented box is exclusively a unit-test fixture, never production evidence.
const basin=():BasinEvidence=>({stationCode:code,riverName:'고현천',basinId:'TEST-ONLY',verification:'confirmed',geometryRole:'station-catchment',sourceUrl:'https://www.geoje.go.kr/unit-test-only',verifiedAt:'2026-10-14T00:00:00Z',validFrom:'2026-01-01T00:00:00Z',validUntil:'2027-01-01T00:00:00Z',geometry:{type:'Polygon',coordinates:[[[128.6,34.86],[128.65,34.86],[128.65,34.9],[128.6,34.9],[128.6,34.86]]]}});

test('official chart reference lines supply original SRSWL, not PFH or zero info fields',()=>{
  const values=getThresholds(graph());assert.deepEqual(values,{attwl:2,wrnwl:2.4,almwl:2.7,srswl:3.07});
});
test('chart station and exact request window must match',()=>{
  for(const change of [{wlobscd:'2503640'},{sdt:end},{edt:start}]){const p=graph();Object.assign(p.info,change);assert.throws(()=>getThresholds(p));}
});
test('chart missing severe series is never substituted by PFH',()=>{
  const p:any=graph();delete p.chart.srsList;assert.throws(()=>getThresholds(p),/参照|참조선/);
});
test('chart numeric null and zero reference data do not imply low risk',()=>{
  for(const value of [null,0,'',true,Infinity]){const p:any=graph();p.chart.srsList=Array(7).fill(value);assert.throws(()=>getThresholds(p));}
});
test('changing or inverted reference lines fail closed',()=>{
  const p=graph();p.chart.srsList[6]=3.1;assert.throws(()=>getThresholds(p));
  p.chart.srsList.fill(2.4);assert.throws(()=>getThresholds(p));
});
test('graph timestamps require exact cardinality and order including the final sample',()=>{
  for(const mutate of [(p:any)=>p.chart.timeList.pop(),(p:any)=>p.chart.timeList.reverse(),(p:any)=>p.chart.wrnList.pop(),(p:any)=>p.chart.wlList.pop(),(p:any)=>p.chart.timeList[6]='14 20:00']){const p=graph();mutate(p);assert.throws(()=>getThresholds(p));}
});
test('water table and graph must agree for the identical observation',()=>{
  const p=graph();p.chart.wlList[6]=1.5;assert.throws(()=>getThresholds(p),/観測|관측값/);
  assert.throws(()=>getThresholds(graph(),{...measurement,wl:null}));
  assert.throws(()=>getThresholds(graph(),{...measurement,wlobscd:'2503640'}));
});
test('public observation remains displayed but scoring thresholds stay missing after chart failure',async()=>{
  const value=await provider(null,true).fetch(location);assert.equal(value.waterLevel,1.35);assert.equal(value.thresholdAvailable,false);
  assert.equal(value.thresholdValidation,'missing');assert.equal(value.status,undefined);assert.equal(value.thresholdEvidence?.originalMapThresholds?.severe,2.4);
});
test('invalid graph does not promote otherwise monotonic map metadata',async()=>{
  const p=graph();p.chart.srsList.fill(0);const value=await provider(p,false,[],{...station,srswl:3.07}).fetch(location);
  assert.equal(value.thresholdAvailable,false);assert.equal(value.waterLevel,1.35);assert.equal(value.thresholdEvidence?.source,'nakdong-public-map');
});
test('verified original references without station catchment do not increase risk coverage',async()=>{
  const value=await provider(graph()).fetch(location);const a=risk(value);assert.equal(value.thresholdValidation,'verified');assert.equal(value.basinMatched,false);
  assert.equal(a.coverage,80);assert.equal(a.factors?.find(x=>x.id==='river')?.available,false);
  // 11-19: 독봉교와 고현 조회 지점은 같은 WAMIS 표준유역(250302)이라 '표준유역 참고'(올리기 전용)로 표시된다. 충족률·점수 반영은 그대로 없음.
  assert.equal(value.standardWatershed?.basinId,'250302');
  const d=homeDisclosure({risk:a,snapshot:{river:{ok:true,...value}} as any,now});assert.ok(!d.badges.includes('수위 기준 불일치'));assert.ok(d.badges.includes('수위 표준유역 참고'));
});
test('reviewed station-specific fixture enables water scoring only after both gates pass',async()=>{
  const value=await provider(graph(),false,[basin()]).fetch(location);assert.equal(value.basinMatched,true);assert.equal(risk(value).coverage,100);
  assert.equal(risk(value).factors?.find(x=>x.id==='river')?.available,true);
});
test('source-backed standard watershed is still not a reviewed station catchment',()=>{
  const standard={...basin(),geometryRole:'standard-watershed',basinId:'250302',riverName:'사등천'};
  assert.equal(verifyBasin(location,{stationCode:code,riverName:'고현천',coordinates:{lat:34.87722222222222,lng:128.63333333333333}},[standard as BasinEvidence],now).status,'invalid');
});
test('a station catchment from a different Gohyeon river cannot authorize Dokbong',()=>{
  const other={...basin(),stationCode:'2012040',basinId:'201204'};
  assert.equal(verifyBasin(location,{stationCode:code,riverName:'고현천',coordinates:{lat:34.87722222222222,lng:128.63333333333333}},[other],now).status,'unverified');
});
test('official standard basin candidate cannot accidentally enter the production verified registry',()=>{
  assert.equal(verifiedRiverBasins.length,0);
  assert.equal(riverBasinReviewNotes[0].geometryRole,'standard-watershed');
  assert.equal(riverBasinReviewNotes[0].basinId,'250302');
});
test('source review description never changes unverified catchment into matched',async()=>{
  const reader=async(url:URL)=>{
    if(url.hostname==='api.hrfco.go.kr')throw new DOMException('Test only','TimeoutError');
    if(url.pathname.endsWith('rthdlatLonList.do'))return [station];
    if(url.pathname.endsWith('wlPopupData.do'))return {info:{wlobscd:code,sdt:start,edt:end},table:[measurement]};
    return graph();
  };
  const value=await new RiverProvider(reader,()=> 'TEST-ONLY',[],()=>now,riverBasinReviewNotes).fetch(location);
  assert.equal(value.basinMatched,false);assert.equal(value.basinVerification?.status,'unverified');assert.equal(value.basinVerification?.basinId,'250302');
  assert.equal(risk(value).coverage,80);assert.match(value.basinVerification?.reason??'',/관측소 전용 유역/);
});
test('receipt summary distinguishes resolved criteria from pending catchment instead of repeating both as missing',()=>{
  const label=riverApplicabilityLabel({ok:true,thresholdAvailable:true,basinMatched:false});
  assert.match(label,/기준수위 확인/);assert.match(label,/관측소 유역 미확인/);assert.doesNotMatch(label,/기준수위·유역 검증 필요/);
});
test('cached official chart retains its original receipt timestamp at another nearby point',async()=>{
  let time=now;const reader=async(url:URL)=>{
    if(url.hostname==='api.hrfco.go.kr')throw new DOMException('Test only','TimeoutError');
    if(url.pathname.endsWith('rthdlatLonList.do'))return [station];
    if(url.pathname.endsWith('wlPopupData.do'))return {info:{wlobscd:code,sdt:start,edt:end},table:[measurement]};
    return graph();
  };
  const p=new RiverProvider(reader,()=> 'TEST-ONLY',[],()=>time);const first=await p.fetch(location);
  time+=60000;const second=await p.fetch({...location,lng:128.6212});
  assert.equal(second.thresholdEvidence?.fetchedAt,first.thresholdEvidence?.fetchedAt);
});
