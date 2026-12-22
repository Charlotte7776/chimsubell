import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ObservationSummary} from '../src/components/ObservationSummary';
import {mapPositionLabel} from '../src/domain/mapPresentation';
const now=Date.parse('2026-11-01T06:00:00Z');
const props={rain:777.3,rainAvailable:true,river:null,riverLabel:'수위 미확인',now};
const render=(extra={})=>renderToStaticMarkup(React.createElement(ObservationSummary,{...props,...extra}));
test('compact observations do not expose stale, unknown-time or unavailable rain as a current number',()=>{
 assert.doesNotMatch(render(),/777\.3/);
 assert.doesNotMatch(render({observedAt:new Date(now-4*3600_000).toISOString()}),/777\.3/);
 assert.doesNotMatch(render({observedAt:new Date(now).toISOString(),rainAvailable:false}),/777\.3/);
 assert.match(render(),/관측시각 미확인/);assert.match(render(),/수위 미확인/);
});
test('compact observations keep categorical forecast and target time separate from actual rain',()=>{
 const html=render({rain:2,observedAt:new Date(now-600_000).toISOString(),weather:{ok:true,currentRainfall:2,observedAt:new Date(now-600_000).toISOString(),expectedRainfall1h:.5,forecastAmount:{kind:'less-than',mm:1},forecastIssuedAt:new Date(now-300_000).toISOString(),forecastAt:new Date(now+1800_000).toISOString()}});
 assert.match(html,/1mm 미만|1 mm 미만/);assert.doesNotMatch(html,/>0\.5/);assert.match(html,/예보 대상/);assert.match(html,/10분 전 자료/);
});
test('compact synthetic values are explicitly separated from real observation and forecast time',()=>{
 const html=render({rain:60,forecast:80,synthetic:true});assert.match(html,/60/);assert.match(html,/80 mm/);assert.match(html,/합성 시연값 · 실제 관측·예보 시각 없음/);
});
test('map marks current position only for a real confirmed GPS location',()=>{
 assert.equal(mapPositionLabel(true,false),'현재 위치');
 for(const pair of [[false,false],[false,true],[true,true]])assert.equal(mapPositionLabel(pair[0],pair[1]),'조회 위치');
});
