import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {rainIntensity,forecastIntensity,rainNotice,rainNoticeKey} from '../src/domain/rainIntensity';
import {facilityKind} from '../src/domain/facilityKind';
import {HazardNotice} from '../src/components/HazardNotice';
import {HomeRainObservationCard} from '../src/components/RainObservationTime';
import type {LiveWeather,RiskZone} from '../src/types';

const now=Date.parse('2026-10-31T12:00:00Z'),iso=(minutes:number)=>new Date(now+minutes*60_000).toISOString();
const weather=(patch:Partial<LiveWeather>={}):LiveWeather=>({ok:true,currentRainfall:35,observedAt:iso(-20),...patch});
const forecast=(min=30,max=50):LiveWeather=>weather({currentRainfall:0,expectedRainfall1h:max,forecastAmount:{kind:'range',minMm:min,maxMm:max},forecastIssuedAt:iso(-20),forecastAt:iso(30)});
for(const [mm,band] of [[0,'none'],[.1,'light'],[2.999,'light'],[3,'moderate'],[14.999,'moderate'],[15,'strong'],[29.999,'strong'],[30,'very-strong'],[60,'very-strong']] as const)test(`KMA intensity boundary ${mm}`,()=>assert.equal(rainIntensity(mm).band,band));
for(const invalid of [undefined,null,-1,NaN,Infinity,'60'])test(`unknown intensity does not become a safe/zero stage: ${String(invalid)}`,()=>assert.equal(rainIntensity(invalid).band,'unknown'));
test('forecast range keeps uncertainty and never uses its upper bound as a confirmed intensity',()=>{
 const view=forecastIntensity(forecast(10,40),{ready:true});assert.equal(view.band,'moderate');assert.equal(view.range,true);assert.match(view.label,/보통 비~매우 강한 비/);
 assert.equal(rainNotice(forecast(10,40),{now}),null);
 assert.equal(rainNotice(forecast(30,50),{now})?.source,'forecast');
 assert.equal(forecastIntensity(forecast(),{ready:false}).band,'unknown');
 assert.equal(forecastIntensity({...forecast(),expectedRainfall1h:100},{ready:true}).band,'unknown');
});
test('fresh heavy observation triggers an app notice with its source time',()=>{
 assert.deepEqual(rainNotice(weather(),{now}),{source:'observed',synthetic:false,label:'매우 강한 비가 관측됐어요',amount:'35 mm/h',at:iso(-20)});
 assert.equal(rainNotice(weather({observedAt:iso(-65)}),{now})?.source,'observed');
});
test('missing, future, expired, unavailable or offline data never raises a live notice',()=>{
 for(const w of [weather({observedAt:undefined}),weather({observedAt:iso(1)}),weather({observedAt:iso(-66)}),weather({ok:false}),weather({currentRainfall:29.99})])assert.equal(rainNotice(w,{now}),null);
 assert.equal(rainNotice(forecast(),{now,offline:true}),null);
 assert.equal(rainNotice({...forecast(),forecastAt:iso(-1)},{now}),null);
 assert.equal(rainNotice({...forecast(),forecastIssuedAt:iso(1)},{now}),null);
});
test('synthetic notice remains explicit and has a separate, time-independent session key',()=>{
 const demo=rainNotice(undefined,{synthetic:true,rain:60,now})!;assert.equal(demo.synthetic,true);assert.match(demo.label,/시연/);
 const live=rainNotice(weather(),{now})!;assert.notEqual(rainNoticeKey('area',demo),rainNoticeKey('area',live));
 assert.equal(rainNoticeKey('area',live),rainNoticeKey('area',{...live,at:iso(-1)}));
 assert.notEqual(rainNoticeKey('area',live),rainNoticeKey('other',live));
});
test('stale observation has unknown colours and its value is not presented as current',()=>{
 const html=renderToStaticMarkup(React.createElement(HomeRainObservationCard,{value:60,available:true,observedAt:iso(-121),now}));
 assert.match(html,/tone-unknown/);assert.doesNotMatch(html,/tone-very-strong/);assert.match(html,/강도 미확인/);
});
test('facility pictograms classify the actual named place, including school gym',()=>{
 assert.equal(facilityKind('고현동 행정복지센터').kind,'civic');
 assert.equal(facilityKind('거제중앙중학교 체육관').kind,'gym');
 assert.equal(facilityKind('장평초등학교').kind,'school');
 assert.equal(facilityKind('마을회관').kind,'community');
 assert.equal(facilityKind('등록 시설').kind,'building');
});
test('flood emphasis keeps simulated and received descriptions separate from current confirmation',()=>{
 const zone={type:'침수',name:'고현시장 교차로',description:'현재 15cm 침수 진행 중',approximate:true} as RiskZone;
 const demo=renderToStaticMarkup(React.createElement(HazardNotice,{zone,synthetic:true}));assert.match(demo,/합성 시연/);assert.match(demo,/실제 침수 관측이 아니/);assert.match(demo,/15cm/);
 const real=renderToStaticMarkup(React.createElement(HazardNotice,{zone}));assert.match(real,/수신 내용/);assert.match(real,/현재 상태 별도 확인/);
});
