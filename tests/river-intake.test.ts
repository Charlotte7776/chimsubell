// 11-11 하천 실시간 자동 접수(관측소 기준수위 도달·홍수특보).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {floodForecastCandidates,floodForecasts,gaugeReadings,riverGaugeCandidates} from '../src/domain/riverIntake';
import {RiverWatch} from '../src/server/riverWatch';

const now=Date.parse('2026-11-11T10:40:00Z'); // KST 19:40
const info=[
  {wlobscd:'2503635',obsnm:'거제시(독봉교)',addr:'경상남도 거제시 상동동',lat:'34-52-38 ',lon:'128-38-00',attwl:'2',wrnwl:'2.4',almwl:'2.7',srswl:'3.07'},
  {wlobscd:'1001602',obsnm:'평창군(송정교)',addr:'강원특별자치도 평창군',lat:'37-37-27',lon:'128-33-04',attwl:'3.1',wrnwl:'4.1',almwl:'5',srswl:'6'},
  {wlobscd:'1001603',obsnm:'태백시(무사교)',addr:'강원 태백시',lat:'37-18-54',lon:'128-59-40',attwl:' ',wrnwl:' ',almwl:' ',srswl:' '},
  {wlobscd:'3001001',obsnm:'순서 틀림',addr:'x',lat:'36-00-00',lon:'127-00-00',wrnwl:'5',almwl:'4',srswl:'6'},
];

test('gauges at or above the official flood-advisory level become river incidents, once per station-level-day',()=>{
  const obs=[
    {wlobscd:'2503635',ymdhm:'202611111930',wl:'2.75'}, // 경보 수위 2.7 이상
    {wlobscd:'1001602',ymdhm:'202611111930',wl:'3.5'},  // 관심 수위만 → 접수 안 함
    {wlobscd:'1001603',ymdhm:'202611111930',wl:'9.0'},  // 기준수위 없음 → 접수 안 함
    {wlobscd:'3001001',ymdhm:'202611111930',wl:'7.0'},  // 기준 순서 이상 → 버림
  ];
  const readings=gaugeReadings(info,obs,now);
  assert.equal(readings.length,1);
  assert.equal(readings[0].level,'홍수경보 수위');assert.equal(readings[0].severity,'high');
  assert.ok(Math.abs(readings[0].lat!-34.8772)<0.001);
  const [c]=riverGaugeCandidates(readings);
  assert.equal(c.source,'river');assert.match(c.title,/독봉교.*홍수경보 수위 도달/);assert.match(c.evidence,/침수 판정 아님/);
  const later=riverGaugeCandidates(gaugeReadings(info,[{wlobscd:'2503635',ymdhm:'202611111940',wl:'2.8'}],now+10*60_000));
  assert.equal(later[0].key,c.key,'같은 날 같은 단계는 같은 사건');
});

test('stale, future, blank or out-of-range readings are ignored',()=>{
  assert.equal(gaugeReadings(info,[{wlobscd:'2503635',ymdhm:'202611111700',wl:'3'}],now).length,0,'90분 넘게 지난 값');
  assert.equal(gaugeReadings(info,[{wlobscd:'2503635',ymdhm:'202611112330',wl:'3'}],now).length,0,'미래 시각');
  assert.equal(gaugeReadings(info,[{wlobscd:'2503635',ymdhm:'202611111930',wl:' '}],now).length,0,'결측');
  assert.equal(gaugeReadings(info,[{wlobscd:'2503635',ymdhm:'202611111930',wl:'2.1'}],now).length,0,'관심 수위만');
});

test('flood forecasts are read by value shape and lifted ones are skipped',()=>{
  const items=floodForecasts([
    {ancdt:'202607151030',wlobscd:'3011665',obsnm:'청주시(미호천교)',rvrnm:'미호강',kind:'홍수경보 발령'},
    {ancdt:'202607151200',obsnm:'청주시(미호천교)',rvrnm:'미호강',kind:'홍수경보 해제'},
    {ancdt:'202607151100',obsnm:'공주시(공주보)',rvrnm:'금강',fctnm:'홍수주의보'},
    {obsnm:'시각 없음',kind:'홍수주의보'},
  ]);
  assert.deepEqual(items.map(i=>i.level),['홍수경보','홍수주의보']);
  const c=floodForecastCandidates(items);
  assert.equal(c[0].severity,'high');assert.match(c[0].title,/미호강 청주시\(미호천교\) 홍수경보 발령/);assert.equal(c[0].key,'river:fldfct:3011665:2026-07-15T10:30:00+09:00');
});

test('river watch: no key is disabled, "no forecast" code 990 is normal, failures do not leak the key',async()=>{
  assert.equal((await new RiverWatch(async()=>({}),()=>undefined,()=>now).readAll()).state,'disabled');
  const urls:string[]=[];
  const ok=new RiverWatch(async url=>{urls.push(url.pathname);if(url.pathname.endsWith('info.json'))return {content:info};if(url.pathname.endsWith('10M.json'))return {content:[{wlobscd:'2503635',ymdhm:'202611111930',wl:'2.5'}]};return {code:'990',message:'검색된 자료가 없습니다.'};},()=>'SECRET',()=>now);
  const v=await ok.readAll();assert.equal(v.state,'received');assert.equal(v.gauges.length,1);assert.equal(v.forecasts.length,0);
  await ok.readAll();assert.equal(urls.length,3,'10분 캐시');
  const bad=await new RiverWatch(async()=>{throw Error('https://api.hrfco.go.kr/SECRET/x failed');},()=>'SECRET',()=>now).readAll();
  assert.equal(bad.state,'unavailable');assert.ok(!JSON.stringify(bad).includes('SECRET'));
});
