import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NATIONAL_REGIONS, REGIONAL_STATE_LABELS, publicReferenceRegion, regionalDataStatus } from '../src/domain/regionalDataStatus';
import { NationalDataStatusView } from '../src/components/NationalDataStatus';
import { QUERY_LOCATION_PRESETS } from '../src/domain/queryLocations';
import { assessRisk } from '../src/domain/risk';
import type { LiveLoadingSources, LiveSnapshot } from '../src/types';

const now = Date.parse('2026-10-21T05:35:00Z');
const at = new Date(now - 5 * 60_000).toISOString();
const targetAt = new Date(now + 25 * 60_000).toISOString();
const pending = (weather = false): LiveLoadingSources => ({ location: false, weather, river: false, radar: false, traffic: false, shelters: false });
const snapshot = (): LiveSnapshot => ({
  location: { ...QUERY_LOCATION_PRESETS.jeonju, address: '공개 기준 조회 지점' }, updatedAt: at,
  weather: { ok: true, observedAt: at, currentRainfall: 0, expectedRainfall1h: 0, forecastIssuedAt: at, forecastAt: targetAt, forecastAmount: { kind: 'exact', mm: 0 } },
  river: { ok: true, observedAt: at, waterLevel: 2.1, basinMatched: false, thresholdAvailable: true, status: '관심' },
  traffic: { ok: true, fetchedAt: at, items: [] }, shelters: { ok: true, fetchedAt: at, items: [] },
  radar: { ok: true, connected: true, dataAvailable: true, width: 2305, height: 2881, observedAt: at, receivedAt: at },
});
const row = (data: ReturnType<typeof regionalDataStatus>, id: string) => data.rows.find(item => item.id === id)!;

test('national coverage: 17 distinct named regions include Jeju without claiming measured coverage', () => {
  assert.equal(NATIONAL_REGIONS.length, 17); assert.equal(new Set(NATIONAL_REGIONS.map(region => region.id)).size, 17);
  assert.ok(NATIONAL_REGIONS.find(region => region.id === 'jeju'));
  assert.match(regionalDataStatus(null).warning, /제주·도서·시군구/);
  assert.match(regionalDataStatus(null).warning, /검증 완료 지역이 아닙니다/);
});
test('national coverage: no snapshot waits rather than reporting zero or safe', () => {
  const value = regionalDataStatus(null, { now });
  assert.equal(row(value, 'weather').state, 'waiting'); assert.equal(row(value, 'forecast').state, 'waiting');
  assert.match(row(value, 'forecast').detail, /기다리는 중/);
  assert.equal(row(value, 'river').state, 'waiting'); assert.doesNotMatch(JSON.stringify(REGIONAL_STATE_LABELS), /안전/);
});
test('national coverage: public reference labels do not infer arbitrary GPS or match an address string', () => {
  const value = snapshot(); assert.equal(publicReferenceRegion(value)?.id, 'jeonbuk');
  value.location = { lat: 35.9, lng: 127.3, address: '전주시 전북특별자치도 서울특별시' };
  assert.equal(publicReferenceRegion(value), undefined);
  assert.match(regionalDataStatus(value).scope, /행정구역 미확인/);
});
test('national coverage: all four existing reference presets have explicit administrative metadata', () => {
  for (const [key, id] of [['geoje','gyeongnam'],['jeonju','jeonbuk'],['cheongju','chungbuk'],['cheonan','chungnam']] as const) {
    const value = snapshot(); value.location = { ...QUERY_LOCATION_PRESETS[key], address: '공개 기준 지점' };
    assert.equal(publicReferenceRegion(value)?.id, id);
  }
});
test('national coverage: same province shows a point only, never province-wide live success', () => {
  const value = regionalDataStatus(snapshot(), { now, selection: 'jeonbuk' });
  assert.equal(value.currentPoint, true); assert.match(value.scope, /한 지점의 자료만/);
  assert.equal(row(value, 'weather').state, 'received');
});
test('national coverage: changing to every other province cannot reuse the current point feeds', () => {
  for (const region of NATIONAL_REGIONS.filter(region => region.id !== 'jeonbuk')) {
    const value = regionalDataStatus(snapshot(), { now, selection: region.id });
    assert.equal(value.currentPoint, false);
    for (const feed of value.rows.filter(item => !['officialAlerts','walking','skTraffic'].includes(item.id))) {
      assert.equal(feed.state, 'unqueried'); assert.equal(feed.at, undefined); assert.equal(feed.targetAt, undefined);
    }
  }
});
test('national coverage: provider approval is not app integration or successful local receipt', () => {
  const value = regionalDataStatus(snapshot(), { now });
  for (const id of ['officialAlerts','walking','skTraffic']) assert.equal(row(value,id).state, 'unlinked');
  assert.match(row(value,'walking').detail, /승인과 앱 연계/);
});
test('national coverage: rainfall success does not turn a missing forecast into success', () => {
  const data = snapshot(); data.weather.forecastAt = null;
  const value = regionalDataStatus(data, { now });
  assert.equal(row(value,'weather').state, 'received'); assert.equal(row(value,'forecast').state, 'stale');
});
test('national coverage: forecast without an amount is not counted as received', () => {
  const data = snapshot(); data.weather.expectedRainfall1h = null; data.weather.forecastAmount = undefined;
  assert.equal(row(regionalDataStatus(data,{now}),'forecast').state, 'missing');
});
test('national coverage: expired forecast target is separate from fresh rainfall', () => {
  const data = snapshot(); data.weather.forecastAt = new Date(now - 1).toISOString();
  const value = regionalDataStatus(data,{now});
  assert.equal(row(value,'forecast').state, 'stale'); assert.equal(row(value,'weather').state, 'received');
});
test('national coverage: forecast retains distinct issue and target time', () => {
  const forecast = row(regionalDataStatus(snapshot(),{now}), 'forecast');
  assert.equal(forecast.state,'received'); assert.equal(forecast.at,at); assert.equal(forecast.targetAt,targetAt);
});
test('national coverage: old and malformed rainfall times cannot become current receipt', () => {
  for (const time of ['2026-10-20T00:00:00Z','invalid']) {
    const data = snapshot(); data.weather.observedAt = time;
    assert.equal(row(regionalDataStatus(data,{now}),'weather').state,'stale');
  }
});
test('national coverage: invalid numeric rainfall is not displayed as a valid regional feed', () => {
  for (const value of [-1,NaN,Infinity]) {
    const data = snapshot(); data.weather.currentRainfall = value;
    assert.equal(row(regionalDataStatus(data,{now}),'weather').state,'missing');
  }
});
test('national coverage: offline overrides all real receipt labels, including initial load', () => {
  for (const data of [null,snapshot()]) {
    const value = regionalDataStatus(data,{now,offline:true});
    assert.ok(value.rows.filter(item => !['officialAlerts','walking','skTraffic'].includes(item.id)).every(item => item.state === 'offline'));
  }
});
test('national coverage: refresh preserves original timestamps and usable data', () => {
  const value = regionalDataStatus(snapshot(),{now,pending:pending(true)});
  assert.equal(row(value,'weather').state,'received'); assert.equal(row(value,'weather').pending,true); assert.equal(row(value,'weather').at,at);
  assert.equal(row(value,'forecast').state,'received'); assert.equal(row(value,'forecast').at,at);
});
test('national coverage: partial loading never counts a pending failed source as received', () => {
  const data = snapshot(); data.weather = {ok:false};
  const value = regionalDataStatus(data,{now,pending:pending(true)});
  assert.equal(row(value,'weather').state,'waiting'); assert.equal(row(value,'forecast').state,'waiting');
  assert.equal(row(value,'traffic').state,'empty');
});
test('national coverage: retained radar expires on the original observation clock', () => {
  const data = snapshot(); data.radar.usingLastValid = true;
  assert.equal(row(regionalDataStatus(data,{now}),'radar').state,'retained');
  assert.equal(row(regionalDataStatus(data,{now:now + 61*60_000}),'radar').state,'stale');
  assert.equal(row(regionalDataStatus(data,{now}),'radar').at,at);
});
test('national coverage: empty traffic and shelter lists never imply road safety or open vacancy', () => {
  const value = regionalDataStatus(snapshot(),{now});
  assert.match(row(value,'traffic').detail,/0건이어도/); assert.match(row(value,'shelters').detail,/빈자리는 미확인/);
});
test('national coverage: received river water remains excluded from score without a catchment', () => {
  const data = snapshot(), value = regionalDataStatus(data,{now});
  assert.equal(row(value,'river').state,'received'); assert.match(row(value,'river').detail,/동일 유역/);
  assert.equal(assessRisk({weather:data.weather,river:data.river,traffic:data.traffic!},now).factors!.find(f => f.id === 'river')!.available,false);
});
test('national coverage: synthetic mode does not lend actual receipt evidence to a province', () => {
  for (const selection of ['current','jeju'] as const) {
    const value = regionalDataStatus(snapshot(),{now,synthetic:true,selection});
    assert.ok(value.rows.filter(item => !['officialAlerts','walking','skTraffic'].includes(item.id)).every(item => item.state === 'synthetic' && item.at === undefined));
  }
});
test('national coverage: projection never mutates snapshots, scores or location', () => {
  const data = snapshot(), original = JSON.stringify(data);
  for (const region of NATIONAL_REGIONS) regionalDataStatus(data,{now,selection:region.id});
  assert.equal(JSON.stringify(data),original);
});
test('national coverage: SSR is labeled, contains all regions, and displays unlinked sources', () => {
  const html = renderToStaticMarkup(React.createElement(NationalDataStatusView,{snapshot:snapshot(),now}));
  assert.match(html,/전국 지역별 자료 상태/); assert.match(html,/제주특별자치도/); assert.match(html,/앱 미연계/);
  assert.match(html,/추가 API 호출은 하지 않습니다/); assert.match(html,/aria-describedby=/); assert.match(html,/aria-live="polite"/);
  assert.match(html,/수신 성공 ≠ 침수 정확도 검증/); assert.doesNotMatch(html,/전국 검증 완료/);
});
test('national coverage: private address strings and precise coordinates do not leak into markup', () => {
  const data = snapshot(); data.location = {lat:35.81234567,lng:127.12345678,address:'private-address-canary'};
  const html = renderToStaticMarkup(React.createElement(NationalDataStatusView,{snapshot:data,now}));
  assert.doesNotMatch(html,/private-address-canary|35\.81234567|127\.12345678/);
});
