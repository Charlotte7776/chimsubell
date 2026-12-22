import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {overviewRegion,observationIsCurrent,priorityRainRegions,type NationalObservation} from '../src/domain/nationalOverview';
import {queryRegions} from '../src/domain/nationalRegions';
import {FreshnessBar} from '../src/components/DashboardPanels';
const now=Date.parse('2026-11-01T06:00:00Z');
const geoje=queryRegions.find(r=>r.province==='경상남도'&&r.district==='거제시'&&!r.town)!;
const jeonju=queryRegions.find(r=>r.province==='전북특별자치도'&&r.district&&!r.town)!;
const base:NationalObservation={region:geoje,synthetic:false,rain:60,observedAt:new Date(now-600_000).toISOString(),score:94,level:'위험'};
test('national overview excludes stale, unknown, future, invalid rain and offline readings',()=>{
 assert.equal(observationIsCurrent(base,now,false),true);
 for(const extra of [{observedAt:undefined},{observedAt:new Date(now-76*60_000).toISOString()},{observedAt:new Date(now+1).toISOString()},{rain:NaN},{rain:null},{rain:-1}])assert.deepEqual(priorityRainRegions([{...base,...extra}],{now}),[]);
 assert.deepEqual(priorityRainRegions([base],{now,offline:true}),[]);
 assert.equal(priorityRainRegions([{...base,rain:29.9}],{now}).length,0);
 assert.equal(priorityRainRegions([{...base,rain:30}],{now}).length,1);
});
test('province filters and risk priority are independent of input order',()=>{
 const highRain={...base,region:jeonju,rain:100,score:70,level:'경계' as const};
 const urgent={...base,score:96};
 assert.deepEqual(priorityRainRegions([highRain,base,urgent],{now}).map(r=>r.score),[96,94,70]);
 assert.deepEqual(priorityRainRegions([highRain,base],{now,province:'전북특별자치도'}),[highRain]);
 assert.deepEqual(priorityRainRegions([base],{now,province:'강원특별자치도'}),[]);
});
test('synthetic observations cannot leak into live national status or vice versa',()=>{
 const demo={...base,synthetic:true,observedAt:undefined};
 assert.deepEqual(priorityRainRegions([demo],{now}),[]);
 assert.deepEqual(priorityRainRegions([base],{now,synthetic:true}),[]);
 assert.equal(priorityRainRegions([demo],{now,synthetic:true})[0],demo);
});
test('regional identity must be exact or from a matching region label, never inferred by nearest point',()=>{
 assert.equal(overviewRegion(geoje)?.code,geoje.code);
 assert.equal(overviewRegion({lat:34.88,lng:128.62,address:'경남 거제시 · 가상 출발지'})?.code,geoje.code);
 assert.equal(overviewRegion({lat:34.88,lng:128.62,address:'선택 위치 · 주소 확인 중'}),undefined);
});
test('local preview status distinguishes deliberately skipped providers from missing credentials',()=>{
 const html=renderToStaticMarkup(React.createElement(FreshnessBar,{synthetic:true,previewOnly:true,feeds:[{id:'weather',label:'강수',state:'waiting',detail:''}]}));
 assert.match(html,/미조회/);assert.match(html,/지도만 연결/);assert.doesNotMatch(html,/아래는 실제 API 상태|수신 대기/);
});
