import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {aggregateDistrictRain,awsHourCandidates,kstTimeToIso,parseAwsHourly,parseAwsStations,parseWarnings,NationalLiveFeed} from '../src/server/nationalLive';
import {OfficialAlerts} from '../src/server/officialAlerts';
import {alertsByProvince,landWarnings,liveOverviewRows,mergeOverviewRows,parseNationalLiveOverview,priorityRainRegions,topRainDistricts} from '../src/domain/nationalOverview';
import {queryRegions} from '../src/domain/nationalRegions';
import {NationalOverview} from '../src/components/NationalOverview';

const STATIONS=`#START7777
# STN           LON           LAT STN_SP          HT     HT_WD  LAU STN STN_KO               STN_EN               FCT_ID   LAW_ID    BASIN LAW_ADDR
   42  126.59737000   35.93681000 01211111      2.05     10.00    0 146 군산오식도           ----                 21F10501 5213014700 ---- 전북특별자치도 군산시 오식도동
  294  128.60459000   34.88818000 41211210     44.83     10.00 4111 159 거제                 ----                 11H20403 4831010800  153 경상남도 거제시 장평동
  313  128.74127000   34.88208000 01111000     70.00     10.00 4111 159 양지암               ----                 11H20403 4831010100  153 경상남도 거제시 능포동
  100  128.71834000   37.67713000 41211110    772.43     10.00 4100 105 대관령               ----                 11D20200 5176038024  282 (산지)강원특별자치도 평창군 대관령면 횡계리
  999  200.00000000   10.00000000 0 0 0 0 0 잘못된좌표 ---- X 0000000000 ---- 없음
#7777END`;
const HOURLY=`#START7777
# YYMMDDHHMI   STN  RE  RE     RN  MI     RN  MI     RN  MI QCM     RN  MI QCM
202611011700   294  60  60   48.4   0   31.0 -60   35.5  -3  60    9.1 -48  60
202611011700   313   0  60    1.0   0    0.0 -60    2.0 -59  60    0.0 -59  60
202611011700    42   0 -99    0.1   0  -99.0 -60  -99.0 -99 -99  -99.0 -99 -99
202611011700   100  60  60   14.5   0    1.0 -60    1.5 -56  60    0.5 -56  60
202611011700   777   0  60    0.0   0    0.0 -60    0.0 -59  60    0.0 -59  60
#7777END`;
const WARNINGS=`#START7777
# REG_UP  REG_UP_KO  REG_ID  REG_KO  TM_FC  TM_EF  WRN  LVL  CMD  ED_TM
L1080000, 경상남도                                , L1082200, 거제시                                  , 202611011400, 202611011500, 호우  , 주의    , 발표,  ,=
S1330000, 제주도전해상                            , S1324110, 제주도남동쪽안쪽먼바다                  , 202611011900, 202611012100, 풍랑  , 주의    , 발표, 03일 새벽(03시~06시),=
#7777END`;
const now=Date.parse('2026-11-01T08:40:00Z'); // 17:40 KST

test('KST stamps, hour candidates and station parsing',()=>{
 assert.equal(kstTimeToIso('202611011700'),'2026-11-01T08:00:00.000Z');assert.equal(kstTimeToIso('20261101170'),null);assert.equal(kstTimeToIso('202613011700'),null);
 assert.deepEqual(awsHourCandidates(now),['202611011700','202611011600']);
 const stations=parseAwsStations(STATIONS);
 assert.deepEqual(stations.map(s=>s.stn),['42','294','313','100']);
 assert.equal(stations[1].districtCode,'48310');assert.equal(stations[1].name,'거제');assert.equal(stations[1].address,'경상남도 거제시 장평동');
});
test('hourly rain keeps -99 as unknown and takes the district maximum over its stations',()=>{
 const hourly=parseAwsHourly(HOURLY);
 assert.equal(hourly.observedAt,'2026-11-01T08:00:00.000Z');assert.equal(hourly.readings.length,5);
 assert.deepEqual(hourly.readings.find(r=>r.stn==='42'),{stn:'42',observedAt:'2026-11-01T08:00:00.000Z',rainHr1:null,rain60Max:null});
 const agg=aggregateDistrictRain(parseAwsStations(STATIONS),hourly.readings);
 assert.equal(agg.unmatchedStations,1);assert.equal(agg.matchedStations,4);
 const geoje=agg.districts.find(d=>d.code==='4831000000')!;
 assert.equal(geoje.rain60,35.5);assert.equal(geoje.rainHr1,31);assert.equal(geoje.stations,2);
 assert.equal(agg.districts.find(d=>d.code.startsWith('52130')),undefined,'all-unknown station must not create a 0 mm district');
 assert.equal(agg.districts.find(d=>d.district==='평창군')?.rain60,1.5);
});
test('warnings parse land and sea rows and sort heavy-rain first',()=>{
 const items=parseWarnings(WARNINGS);
 assert.equal(items.length,2);assert.equal(items[0].sea,false);assert.equal(items[1].sea,true);assert.equal(items[1].endNote,'03일 새벽(03시~06시)');
 assert.deepEqual(landWarnings(items.slice().reverse()).map(w=>w.regionName),['거제시']);
});
test('feed caches, holds failures without zeroing and reports missing API grants',async()=>{
 let calls:string[]=[];let clock=now;
 const fetcher=(async(url:URL|string)=>{const u=String(url);calls.push(u.split('?')[0].split('/').pop()!);
  if(u.includes('stn_inf'))return new Response(Buffer.from(STATIONS),{status:200});
  if(u.includes('awsh'))return new Response(Buffer.from(HOURLY),{status:200});
  return new Response(JSON.stringify({result:{status:403}}),{status:403});}) as typeof fetch;
 const feed=new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>clock,minStations:1});
 const short=new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>clock});
 assert.equal((await short.readRain()).state,'error','a 4-station list is a partial response and must not be used');
 const rain=await feed.readRain();
 assert.equal(rain.state,'received');assert.equal(rain.districts.length,2);assert.equal(rain.stationCount,5);
 assert.ok(!JSON.stringify(rain).includes('authKey'));
 await feed.readRain();assert.deepEqual(calls.filter((_,i)=>i>0),['stn_inf.php','awsh.php'],'second read within 10 minutes uses the cache');
 const warnings=await feed.readWarnings();assert.equal(warnings.state,'error');assert.equal(warnings.code,'NATIONAL_API_NOT_GRANTED');assert.match(warnings.message,/활용신청/);
 clock+=11*60_000;calls=[];
 const failing=new NationalLiveFeed({key:()=>'k',reserve:async()=>{throw Error('일일 호출 제한');},fetcher,clock:()=>clock,minStations:1});
 const held=await failing.readRain();assert.equal(held.state,'error');assert.equal(held.districts.length,0);
 const none=new NationalLiveFeed({key:()=>undefined,reserve:async()=>{},fetcher});assert.equal((await none.readRain()).state,'unlinked');
});
test('official alerts readAll shares the one-minute cache and keeps only the last 24 hours',async()=>{
 let calls=0;const t=new Date(now-3600_000+9*3600_000).toISOString().slice(0,19).replace('T',' ');const old=new Date(now-30*3600_000+9*3600_000).toISOString().slice(0,19).replace('T',' ');
 const fetcher=(async()=>{calls++;return new Response(JSON.stringify({header:{resultCode:'00'},totalCount:2,body:[{SN:'1',CRT_DT:t,MSG_CN:'거제시 아주동 통제',RCPTN_RGN_NM:'경상남도 거제시',EMRG_STEP_NM:'안전안내',DST_SE_NM:'교통'},{SN:'2',CRT_DT:old,MSG_CN:'옛 문자',RCPTN_RGN_NM:'서울특별시',EMRG_STEP_NM:'안전안내',DST_SE_NM:'기타'}]}));}) as typeof fetch;
 const alerts=new OfficialAlerts({key:()=>'k',fetcher,clock:()=>now});
 const all=await alerts.readAll();assert.equal(all.state,'received');assert.equal(all.items.length,1);
 const geoje=await alerts.read(queryRegions.find(r=>r.code==='4831000000')!);assert.equal(geoje.items.length,1);assert.equal(calls,1);
 assert.deepEqual(alertsByProvince(all.items),[['경상남도',1]]);
});
test('overview payload validation, row merge, priority and top list',()=>{
 const geoje=queryRegions.find(r=>r.code==='4831000000')!;
 const payload={checkedAt:new Date(now).toISOString(),rain:{state:'received',observedAt:'2026-11-01T08:00:00.000Z',stationCount:5,matchedStations:4,districts:[{code:'4831000000',rain60:35.5,rainHr1:31,stations:2,observedAt:'2026-11-01T08:00:00.000Z'},{code:'5176000000',rain60:1.5,rainHr1:1,stations:1,observedAt:'2026-11-01T08:00:00.000Z'}],message:'m'},warnings:{state:'received',items:[],message:'w'},alerts:{state:'received',items:[],message:'a'}};
 const parsed=parseNationalLiveOverview(payload);assert.equal(parsed.rain.districts[0].name,geoje.name);
 assert.throws(()=>parseNationalLiveOverview({...payload,rain:{...payload.rain,districts:[{code:'0000000000',rain60:1,rainHr1:1,stations:1,observedAt:'2026-11-01T08:00:00.000Z'}]}}),/NATIONAL_LIVE_INVALID/);
 assert.throws(()=>parseNationalLiveOverview({...payload,rain:{...payload.rain,districts:[{code:'4831000000',rain60:-1,rainHr1:1,stations:1,observedAt:'2026-11-01T08:00:00.000Z'}]}}),/NATIONAL_LIVE_INVALID/);
 const rows=liveOverviewRows(parsed.rain.districts);assert.equal(rows.length,2);assert.equal(rows[0].level,'판단 보류');assert.equal(rows[0].score,null);
 const local={region:geoje,rain:40,observedAt:new Date(now-60_000).toISOString(),synthetic:false,score:94,level:'위험' as const};
 const merged=mergeOverviewRows(rows,[local],now);assert.equal(merged.length,2);assert.equal(merged.find(r=>r.region.code===geoje.code)?.score,94);
 assert.deepEqual(priorityRainRegions(rows,{now}).map(r=>r.region.district),['거제시']);
 assert.deepEqual(topRainDistricts(parsed.rain.districts,now).map(d=>d.district),['거제시','평창군']);
 assert.deepEqual(topRainDistricts(parsed.rain.districts,now+2*3600_000),[],'stale hourly statistics drop out of the top list');
});
test('national overview renders live panels and never calls empty data safe',()=>{
 const geoje=queryRegions.find(r=>r.code==='4831000000')!;
 const live={data:parseNationalLiveOverview({checkedAt:new Date().toISOString(),rain:{state:'received',observedAt:new Date(Date.now()-600_000).toISOString(),stationCount:700,matchedStations:690,districts:[{code:'4831000000',rain60:35.5,rainHr1:31,stations:2,observedAt:new Date(Date.now()-600_000).toISOString()}],message:'m'},warnings:{state:'received',fetchedAt:new Date().toISOString(),items:[{regionUpName:'경상남도',regionName:'거제시',issuedAt:new Date().toISOString(),effectiveAt:new Date().toISOString(),kind:'호우',level:'주의',command:'발표',endNote:'',sea:false}],message:'w'},alerts:{state:'received',fetchedAt:new Date().toISOString(),items:[],message:'a'}}),failed:false,loading:false};
 const rows=liveOverviewRows(live.data.rain.districts);
 const html=renderToStaticMarkup(React.createElement(NationalOverview,{rows,synthetic:false,province:'',onProvince:()=>{},onOpen:()=>{},onQuery:()=>{},live}));
 assert.match(html,/전국 상시 수집/);assert.match(html,/700지점/);assert.match(html,/호우 주의/);assert.match(html,/거제시/);assert.match(html,/안전을 뜻하지 않습니다/);assert.doesNotMatch(html,/전국 일괄 수집 미연결/);
 const failed=renderToStaticMarkup(React.createElement(NationalOverview,{rows:[],synthetic:false,province:'',onProvince:()=>{},onOpen:()=>{},onQuery:()=>{},live:{data:null,failed:true,loading:false}}));
 assert.match(failed,/응답 없음/);assert.match(failed,/수신 실패/);
 const legacy=renderToStaticMarkup(React.createElement(NationalOverview,{rows:[],synthetic:false,province:'',onProvince:()=>{},onOpen:()=>{},onQuery:()=>{}}));
 assert.match(legacy,/전국 일괄 수집 미연결/);
 void geoje;
});
