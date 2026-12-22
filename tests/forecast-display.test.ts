import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {parseKmaForecast,parseForecastAmount} from '../src/server/weatherParser';
import {forecastAmountDisplay} from '../src/domain/forecastAmount';
import {forecastPresentation,forecastClock} from '../src/domain/forecastPresentation';
import {ForecastCard} from '../src/components/ForecastCard';
import {ForecastHours} from '../src/components/ForecastHours';
import {assessRisk} from '../src/domain/risk';
import {assessRisk as previousRisk} from '../../../rain-age-20261018/app/src/domain/risk';
import type {LiveWeather} from '../src/types';

const now=Date.parse('2026-10-18T11:42:00Z'),base={baseDate:'20261018',baseTime:'2030'};
const row=(value:unknown)=>({category:'RN1',baseDate:'20261018',baseTime:'1930',fcstDate:'20261018',fcstTime:'2100',fcstValue:value});
const parse=(rows:any[])=>parseKmaForecast({response:{header:{resultCode:'00'},body:{items:{item:rows}}}},base,now);
const weather=(value:unknown='1mm 미만'):LiveWeather=>({ok:true,observedAt:'2026-10-18T11:00:00Z',currentRainfall:1.6,...parse([row(value)])});
const card=(w:LiveWeather,extra:object={})=>renderToStaticMarkup(React.createElement(ForecastCard,{weather:w,now,...extra}));
const hours=(w:LiveWeather,extra:object={})=>renderToStaticMarkup(React.createElement(ForecastHours,{weather:w,now,...extra}));

test('less-than source category survives parsing without claiming exact 0.5mm on either UI',()=>{
 const w=weather();assert.equal(w.expectedRainfall1h,.5);assert.deepEqual(w.forecastAmount,{kind:'less-than',mm:1});assert.deepEqual(w.hourly?.[0].amount,w.forecastAmount);
 for(const dashboard of [false,true]){const html=card(w,{dashboard});assert.match(html,/1mm 미만/);assert.match(html,/범주형 예보/);assert.doesNotMatch(html,/0\.5/);}
 const graph=hours(w);assert.match(graph,/1mm 미만/);assert.match(graph,/수치 막대를 표시하지/);assert.doesNotMatch(graph,/0\.5|height:/);
});
test('an actual exact half millimetre is not reverse-inferred to a less-than category',()=>{
 const w=weather('0.5mm');assert.deepEqual(w.forecastAmount,{kind:'exact',mm:.5});assert.match(card(w),/0\.5 mm/);assert.doesNotMatch(card(w),/1mm 미만/);assert.match(hours(w),/height:/);
});
test('no-rain, exact zero and numerical ranges retain different source meanings',()=>{
 assert.equal(forecastPresentation(weather('강수없음'),{now}).valueLabel,'강수 없음');
 assert.equal(forecastPresentation(weather('0'),{now}).valueLabel,'0 mm');
 const w=weather('30~50mm');assert.equal(w.expectedRainfall1h,50);assert.equal(forecastPresentation(w,{now}).valueLabel,'30~50 mm');assert.doesNotMatch(hours(w),/height:/);
});
test('unknown, malformed and hostile amounts do not become exact numerical forecasts',()=>{
 for(const value of [null,undefined,'','-','<script>alert(1)</script>','5mm 이상','50~30mm',-1,Infinity]){
  assert.equal(parseForecastAmount(value),undefined);assert.equal(parse([row(value)]).expectedRainfall1h,null);assert.doesNotMatch(card(weather(value)),/<script|alert\(1\)|>0\.5/);
 }
});
test('legacy numeric conversion alone is not evidence of the original forecast category',()=>{
 const w=weather();delete w.forecastAmount;delete w.hourly![0].amount;
 assert.equal(forecastPresentation(w,{now}).state,'unknown-amount');assert.doesNotMatch(card(w),/0\.5|1mm 미만/);assert.match(hours(w),/범주 미확인/);assert.doesNotMatch(hours(w),/height:/);
});
test('category metadata must agree with the numerical value used internally',()=>{
 for(const [a,n] of [[{kind:'less-than',mm:1},1],[{kind:'range',minMm:5,maxMm:3},3],[{kind:'none'},.5],[{kind:'exact',mm:NaN},0]])assert.equal(forecastAmountDisplay(a,n as number).known,false);
});
test('publication time is the provider row, never the requested base or receipt clock',()=>{
 const w=weather();assert.equal(w.forecastIssuedAt,'2026-10-18T10:30:00.000Z');assert.equal(w.forecastAt,'2026-10-18T12:00:00.000Z');
 const html=card(w);assert.match(html,/19:30 KST/);assert.match(html,/21:00 KST/);assert.doesNotMatch(html,/20:30 KST|20:42 KST/);assert.equal((html.match(/<time/g)||[]).length,2);
 assert.match(html,/datetime="2026-10-18T10:30:00.000Z"/i);assert.match(html,/datetime="2026-10-18T12:00:00.000Z"/i);
});
test('missing or conflicting source publication is not fabricated from the requested base',()=>{
 for(const r of [{...row('1mm 미만'),baseDate:undefined,baseTime:undefined},{...row('1mm 미만'),baseTime:'9960'}]){const result=parse([r]);assert.equal(result.forecastIssuedAt,null);assert.equal(result.expectedRainfall1h,null);assert.equal(result.hourly.length,0);}
 const mixed=parse([row('0'),{...row('1'),baseTime:'1830',fcstTime:'2200'}]);assert.equal(mixed.forecastIssuedAt,null);assert.equal(mixed.expectedRainfall1h,null);
});
test('duplicate target times and future issue times do not present usable forecasts',()=>{
 assert.equal(parse([row('0'),row('1')]).expectedRainfall1h,null);
 assert.equal(parse([{...row('1'),baseTime:'2130'}]).expectedRainfall1h,null);
});
test('KST publication and target clocks include dates across midnight',()=>{
 assert.equal(forecastClock('2026-10-18T15:00:00Z')?.label,'10/19 00:00 KST');
 assert.equal(forecastClock('2026-02-30T15:00:00Z'),undefined);
});
test('a refresh retains both original source clocks and category',()=>{
 const before=forecastPresentation(weather(),{now}),pending=forecastPresentation(weather(),{now,pending:true});assert.deepEqual(before.issued,pending.issued);assert.deepEqual(before.target,pending.target);assert.equal(pending.valueLabel,'1mm 미만');assert.match(pending.notice,/원래 발표·대상 시각 유지/);
});
test('missing, stale, future, passed, badly ordered or outside-hour times withhold the value',()=>{
 const cases:[Partial<LiveWeather>,string][]=[
 [{forecastIssuedAt:null},'unknown-time'],[{forecastAt:null},'unknown-time'],
 [{forecastIssuedAt:new Date(now+60000).toISOString()},'future-issue'],
 [{forecastAt:new Date(now).toISOString()},'target-passed'],
 [{forecastIssuedAt:new Date(now-121*60000).toISOString()},'old-issue'],
 [{forecastAt:new Date(now+66*60000).toISOString()},'outside-hour'],
 [{forecastAt:'2026-10-18T10:00:00Z'},'invalid-order']];
 for(const [change,state] of cases){const w={...weather(),...change},view=forecastPresentation(w,{now});assert.equal(view.state,state);assert.equal(view.valueLabel,'—');assert.doesNotMatch(card(w),/0\.5|>1mm 미만/);}
});
test('offline, failed and waiting states never show a fresh-looking rain forecast',()=>{
 assert.equal(forecastPresentation(weather(),{now,offline:true}).state,'offline');assert.doesNotMatch(hours(weather(),{offline:true}),/1mm 미만|height:/);
 assert.equal(forecastPresentation({ok:false},{now,pending:true}).state,'waiting');assert.equal(forecastPresentation({ok:false},{now}).state,'unavailable');
});
test('synthetic scenarios have no real publication or target datetime',()=>{
 const html=card(weather(),{synthetic:true,syntheticValue:40});assert.match(html,/합성 시연/);assert.doesNotMatch(html,/datetime=|19:30|21:00/);
 assert.doesNotMatch(hours(weather(),{synthetic:true}),/datetime=|height:/);
});
test('six-hour plot preserves categories and rejects past or remote target times',()=>{
 const w=weather();w.hourly=[{at:new Date(now-1).toISOString(),rainfall:99,amount:{kind:'exact',mm:99}},...w.hourly!,{at:new Date(now+7*3600000).toISOString(),rainfall:88,amount:{kind:'exact',mm:88}}];
 const html=hours(w);assert.match(html,/대상\(KST\)/);assert.match(html,/19:30 KST/);assert.match(html,/21:00 KST/);assert.doesNotMatch(html,/99 mm|88 mm/);
});
test('existing risk scores, thresholds and coverage are unchanged for valid numerical inputs',()=>{
 for(const rainfall of [0,.5,1,10,30,50,80,100])for(const forecast of [0,.5,1,10,30,50,80,100]){
  const input={weather:{...weather(String(forecast)),currentRainfall:rainfall},river:{ok:false},traffic:{ok:true,fetchedAt:new Date(now).toISOString(),items:[]}};
  const before=previousRisk(input,now),after=assessRisk(input,now);
  // 11-19: 참고 기준 목록에 기상청 호우 긴급재난문자를 추가했다(점수와 무관). 참고 목록은 비교에서 뺀다.
  const projection=(r:ReturnType<typeof assessRisk>)=>({...r,references:undefined,factors:r.factors?.map(f=>({...f,value:f.id==='forecast'?'display':f.value,detail:f.id==='forecast'?'display':f.detail}))});
  assert.deepEqual(projection(after),projection(before));
 }
 const factor=assessRisk({weather:weather(),river:{ok:false},traffic:{ok:true,fetchedAt:new Date(now).toISOString(),items:[]}},now).factors!.find(f=>f.id==='forecast')!;assert.equal(factor.value,'1mm 미만');assert.doesNotMatch(factor.value,/0\.5/);
});
test('both surfaces use shared forecast cards without new timers or provider requests',()=>{
 for(const path of ['src/components/HomeObservations.tsx','src/Dashboard.tsx'])assert.match(readFileSync(path,'utf8'),/ForecastCard/);
 for(const path of ['src/components/ForecastCard.tsx','src/components/ForecastHours.tsx','src/domain/forecastPresentation.ts'])assert.doesNotMatch(readFileSync(path,'utf8'),/fetch\(|setInterval\(|setTimeout\(/);
 assert.doesNotMatch(readFileSync('src/Dashboard.tsx','utf8'),/displayNumber\(hour\.rainfall\)|다음 1시간 \$\{/);
});
