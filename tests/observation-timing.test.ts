import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {observationTiming} from '../src/domain/observationTiming';
import {RainObservationTime,HomeRainObservationCard} from '../src/components/RainObservationTime';
import {DashboardMetric} from '../src/components/DashboardCards';
import {HomeRiskCard} from '../src/components/HomeRiskCard';
import {currentLiveValues} from '../src/domain/livePresentation';
import {assessRisk,RISK_POLICY} from '../src/domain/risk';
import {readFileSync} from 'node:fs';

const now=Date.parse('2026-10-18T11:42:00Z'),at='2026-10-18T11:00:00Z';
const markup=(props:Parameters<typeof observationTiming>[0])=>renderToStaticMarkup(React.createElement(RainObservationTime,props));
test('rain time shows real KST observation and minute age, not response time',()=>{
 const result=observationTiming({observedAt:at,now});
 assert.equal(result.clockLabel,'관측 10/18 20:00 KST');assert.equal(result.ageLabel,'42분 전 자료');assert.equal(result.state,'recent');
 const html=markup({observedAt:at,now});assert.match(html,/datetime="2026-10-18T11:00:00.000Z"/i);assert.match(html,/지금 내리는 비와 다를 수/);assert.doesNotMatch(html,/20:42|방금|실시간 수신/);
});
test('refresh keeps original clock and old age while showing pending separately',()=>{
 const plain=observationTiming({observedAt:at,now}),refresh=observationTiming({observedAt:at,now,pending:true});
 assert.equal(refresh.clockLabel,plain.clockLabel);assert.equal(refresh.ageLabel,plain.ageLabel);assert.match(refresh.refreshNote!,/원래 관측시각 유지/);
});
test('elapsed minutes advance even without a new response',()=>{
 assert.equal(observationTiming({observedAt:at,now}).ageLabel,'42분 전 자료');
 assert.equal(observationTiming({observedAt:at,now:now+60000}).ageLabel,'43분 전 자료');
});
test('sub-minute records are not labelled instant rainfall',()=>{
 const fresh=observationTiming({observedAt:new Date(now-5000).toISOString(),now});assert.equal(fresh.ageLabel,'1분 미만 전 자료');assert.match(fresh.notice,/관측 당시 값/);
});
test('one-hour age emphasis is distinct from the existing 120-minute expiry',()=>{
 assert.equal(observationTiming({observedAt:new Date(now-59999*60).toISOString(),now}).state,'recent');
 const hour=observationTiming({observedAt:new Date(now-60*60000).toISOString(),now});assert.equal(hour.state,'elapsed');assert.equal(hour.timeUsable,true);assert.match(hour.notice,/1시간 이상/);
 const boundary=observationTiming({observedAt:new Date(now-120*60000).toISOString(),now});assert.equal(boundary.state,'elapsed');assert.equal(boundary.timeUsable,true);
 const expired=observationTiming({observedAt:new Date(now-120*60000-1).toISOString(),now});assert.equal(expired.state,'expired');assert.equal(expired.timeUsable,false);assert.match(expired.notice,/120분 초과/);
 assert.equal(RISK_POLICY.maxWeatherAgeMinutes,120);
});
test('missing or malformed timestamps never become zero-minute fresh observations',()=>{
 for(const observedAt of [undefined,'','not-a-time','2026-02-30T11:00:00Z','2026-10-18T99:00:00Z']){
  const result=observationTiming({observedAt,now});assert.equal(result.state,'unknown');assert.equal(result.timeUsable,false);assert.equal(result.dateTime,undefined);assert.equal(result.ageLabel,'경과시간 미확인');
  const html=markup({observedAt,now});assert.doesNotMatch(html,/0분 전|1분 미만 전|datetime=/);
 }
 assert.equal(observationTiming({observedAt:at,now:NaN}).state,'unknown');
});
test('initial waiting is not a fabricated source timestamp',()=>{
 const html=markup({now,pending:true});assert.match(html,/관측 조회 중/);assert.match(html,/경과시간 미확인/);assert.doesNotMatch(html,/datetime=|0분 전/);
});
test('future timestamps warn about clock mismatch instead of clamping to zero ago',()=>{
 for(const minutes of [1,4,6,60]){const result=observationTiming({observedAt:new Date(now+minutes*60000).toISOString(),now});assert.equal(result.state,'future');assert.equal(result.ageLabel,'기기 시각보다 이후');assert.equal(result.timeUsable,minutes<=5);assert.doesNotMatch(result.ageLabel,/-\d|0분/);}
});
test('KST calendar date remains correct across midnight and midnight is 00',()=>{
 const result=observationTiming({observedAt:'2026-10-18T15:00:00Z',now:Date.parse('2026-10-18T15:30:00Z')});assert.equal(result.clockLabel,'관측 10/19 00:00 KST');assert.equal(result.ageLabel,'30분 전 자료');
});
test('offline preserves age and original time instead of claiming a refresh',()=>{
 const result=observationTiming({observedAt:at,now,offline:true,pending:true});assert.equal(result.ageLabel,'42분 전 자료');assert.match(result.refreshNote!,/오프라인/);assert.doesNotMatch(result.refreshNote!,/갱신 중/);
});
test('synthetic scenarios do not inherit real source times or real-data age',()=>{
 const html=markup({observedAt:at,now,synthetic:true});assert.match(html,/합성 자료/);assert.match(html,/실제 관측시각 없음/);assert.doesNotMatch(html,/datetime=|42분 전|20:00/);
});
test('mobile observed zero remains real zero and has an adjacent source clock',()=>{
 const html=renderToStaticMarkup(React.createElement(HomeRainObservationCard,{value:0,available:true,observedAt:at,now}));assert.match(html,/관측 강수/);assert.match(html,/>0<small>mm\/h/);assert.match(html,/42분 전 자료/);assert.doesNotMatch(html,/현재 강수/);
});
test('expired readings are hidden on mobile and excluded by unchanged risk policy',()=>{
 const old=new Date(now-121*60000).toISOString(),weather={ok:true,observedAt:old,currentRainfall:50},traffic={ok:true,fetchedAt:new Date(now).toISOString(),items:[]};
 const snapshot={location:{lat:35.8242,lng:127.148,address:'합성 조회점'},weather,traffic,river:{ok:false},shelters:{ok:false},radar:{ok:false},updatedAt:new Date(now).toISOString()};
 const projection=currentLiveValues(snapshot,now),risk=assessRisk({weather,traffic,river:snapshot.river},now);
 assert.ok(Number.isNaN(projection.weather.currentRainfall));assert.equal(risk.level,'판단 보류');assert.equal(risk.factors!.find(f=>f.id==='rain')!.available,false);
 const html=renderToStaticMarkup(React.createElement(HomeRainObservationCard,{value:50,available:true,observedAt:old,now}));assert.match(html,/>—<small>mm\/h/);assert.match(html,/121분 전 자료/);assert.match(html,/표시·판단 제외/);assert.doesNotMatch(html,/>50<small/);
});
test('desktop uses identical clock disclosure without an extra ambiguous time row',()=>{
 const timing=React.createElement(RainObservationTime,{observedAt:at,now});
 const html=renderToStaticMarkup(React.createElement(DashboardMetric,{icon:null,label:'관측 강수량',value:'1.6',unit:'mm/h',detail:'다음 1시간 예보',note:'기상청',timeDisplay:timing}));
 assert.match(html,/42분 전 자료/);assert.match(html,/20:00 KST/);assert.equal((html.match(/<time/g)||[]).length,1);assert.doesNotMatch(html,/시각 미확인/);
});
test('first-viewport risk card can show compact rain age separately from screen query time',()=>{
 const html=renderToStaticMarkup(React.createElement(HomeRiskCard,{risk:{level:'낮음',score:2,reason:'합성 시험'},disclosure:{pending:false,badges:[],note:'시험'},lastUpdated:'20:42',rainObservation:{observedAt:at,now}}));
 assert.match(html,/20:00 KST/);assert.match(html,/42분 전 자료/);assert.match(html,/화면 조회 20:42/);assert.match(html,/안전 판정이 아닙니다/);
});
test('UI source uses shared age display and existing clock; no added provider polling',()=>{
 const home=readFileSync('src/screens/Home.tsx','utf8'),dashboard=readFileSync('src/Dashboard.tsx','utf8'),component=readFileSync('src/components/RainObservationTime.tsx','utf8');
 assert.match(home,/<HomeObservations compact/);assert.match(readFileSync('src/components/HomeObservations.tsx','utf8'),/HomeRainObservationCard/);assert.match(home,/HomeObservations/);assert.match(dashboard,/RainObservationTime \{\.\.\.observationOptions\}/);
 assert.doesNotMatch(component,/fetch\(|setInterval\(|setTimeout\(/);
});
