import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {NATIONAL_BASELINE} from '../src/data/nationalBaseline';
import {NATIONAL_REGIONS,regionalDataStatus} from '../src/domain/regionalDataStatus';
import {mapDataStatus} from '../src/domain/mapDataStatus';
import {MapDataNotice} from '../src/components/MapDataNotice';
import {NationalDataStatusView} from '../src/components/NationalDataStatus';
import type {LiveSnapshot,LiveLoadingSources} from '../src/types';

const now=Date.parse('2026-10-21T06:05:00Z'),at=new Date(now-60_000).toISOString();
const pending:LiveLoadingSources={weather:false,river:false,radar:false,traffic:false,shelters:false,location:false};
const snapshot=():LiveSnapshot=>({location:{lat:35,lng:128,address:'private-canary'},updatedAt:at,
  weather:{ok:true,observedAt:at,currentRainfall:0},river:{ok:false},radar:{ok:false,connected:false},
  traffic:{ok:true,items:[],fetchedAt:at},shelters:{ok:true,items:[],fetchedAt:at}});
const row=(data:LiveSnapshot|null,id:string,options={})=>regionalDataStatus(data,{now,...options}).rows.find(item=>item.id===id)!;

test('national acquisition: preserved directory has all 17 address regions and reconciled totals',()=>{
  assert.equal(Object.keys(NATIONAL_BASELINE.water.regions).length,17);
  assert.equal(Object.values(NATIONAL_BASELINE.water.regions).reduce((a:number,b)=>a+b,0),947);
  for(const {id}of NATIONAL_REGIONS)assert.ok(NATIONAL_BASELINE.water.regions[id]>0);
  assert.equal(NATIONAL_BASELINE.water.regions.jeju,4);
});
test('national acquisition: raw roads remain separate from current hazard coverage',()=>{
  assert.equal(NATIONAL_BASELINE.roads.links,1564022);assert.equal(NATIONAL_BASELINE.roads.nodes,1184340);
  assert.equal(NATIONAL_BASELINE.kind,'acquired-reference-data-not-live');
  assert.equal(NATIONAL_BASELINE.currentFeedCoverageVerified,false);assert.equal(NATIONAL_BASELINE.riskScoreEligible,false);
});
test('national acquisition: public weather snapshot retains island stations and original clock',()=>{
  assert.equal(NATIONAL_BASELINE.weather.stations,97);
  for(const name of ['울릉도','백령도','제주','흑산도'])assert.ok((NATIONAL_BASELINE.weather.islandStations as readonly string[]).includes(name));
  assert.match(NATIONAL_BASELINE.weather.observedAt,/T15:00:00\+09:00$/);
});
test('national states: fresh validated empty lists have a distinct confirmed-empty status',()=>{
  for(const id of ['traffic','shelters']){
    const value=row(snapshot(),id);assert.equal(value.state,'empty');assert.match(value.detail,/조회 범위.*0건/);
    assert.match(value.detail,/안전을 뜻하지 않습니다/);
  }
});
test('national states: zero rainfall is a valid received value, not missing or empty',()=>{
  assert.equal(row(snapshot(),'weather').state,'received');
});
test('national states: failed source cannot be treated as no records',()=>{
  const data=snapshot();data.traffic={ok:false,items:[],fetchedAt:at};
  assert.equal(row(data,'traffic').state,'error');assert.match(row(data,'traffic').detail,/자료 유무를 판단할 수 없습니다/);
});
test('national states: missing amount with a successful envelope remains unconfirmed',()=>{
  const data=snapshot();data.weather.currentRainfall=undefined;
  assert.equal(row(data,'weather').state,'missing');
});
test('national states: unavailable weather independently marks forecast failure',()=>{
  const data=snapshot();data.weather={ok:false};assert.equal(row(data,'forecast').state,'error');
});
test('national states: expired empty source is stale, not fresh no-data',()=>{
  const data=snapshot();data.traffic!.fetchedAt=new Date(now-11*60_000).toISOString();
  assert.equal(row(data,'traffic').state,'stale');
});
test('national states: incomplete empty list is not confirmed empty',()=>{
  const data=snapshot();data.traffic!.omittedCount=1;assert.equal(row(data,'traffic').state,'missing');
});
test('national states: refreshing failure remains waiting; it never becomes empty',()=>{
  const data=snapshot();data.traffic!.ok=false;
  assert.equal(row(data,'traffic',{pending:{...pending,traffic:true}}).state,'waiting');
});
test('national states: other-region archival data never lends a live success or timestamp',()=>{
  for(const {id}of NATIONAL_REGIONS){const value=row(snapshot(),'traffic',{selection:id});
    assert.equal(value.state,'unqueried');assert.equal(value.at,undefined);}
});
test('national states: unlinked private sources remain unlinked despite national originals',()=>{
  for(const id of ['officialAlerts','walking','skTraffic'])assert.equal(row(snapshot(),id).state,'unlinked');
});
test('map warning: initial, empty, failure, stale and offline all reject blank-map safety',()=>{
  const failed=snapshot();failed.traffic!.ok=false;
  const stale=snapshot();stale.traffic!.fetchedAt='2020-01-01T00:00:00Z';
  for(const [data,options,state]of [[null,{},'waiting'],[snapshot(),{},'empty'],[failed,{},'error'],[stale,{},'stale'],[snapshot(),{offline:true},'offline']] as const){
    const result=mapDataStatus(data,{now,...options});assert.equal(result.state,state);
    assert.match(result.detail,/空|빈 지도/);assert.match(result.detail,/안전을 뜻하지 않습니다/);
  }
});
test('map warning: hidden hazard layer and synthetic map are explicitly labeled',()=>{
  assert.match(mapDataStatus(snapshot(),{now,showHazards:false}).title,/표시 꺼짐/);
  const demo=mapDataStatus(snapshot(),{now,synthetic:true});assert.equal(demo.state,'synthetic');assert.match(demo.title,/실제 위험자료 아님/);
});
test('map warning: SSR is visible text, not a color-only indicator or GPS disclosure',()=>{
  const html=renderToStaticMarkup(React.createElement(MapDataNotice,{status:mapDataStatus(snapshot(),{now})}));
  assert.match(html,/role="note"/);assert.match(html,/조회 범위 0건/);assert.match(html,/현장 통제/);
  assert.doesNotMatch(html,/private-canary/);
});
test('national acquisition: UI separates reference originals from live status',()=>{
  const html=renderToStaticMarkup(React.createElement(NationalDataStatusView,{snapshot:snapshot(),now}));
  assert.match(html,/기초·과거 자료 · 실시간 아님/);assert.match(html,/947/);assert.match(html,/1,564,022/);
  assert.match(html,/일강수량 자료로 시간당 강수·예보와 다르며/);assert.match(html,/빈 지도는 안전을 뜻하지 않습니다/);
});
