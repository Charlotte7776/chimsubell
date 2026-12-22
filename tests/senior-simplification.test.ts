import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gpsRegionLabel } from '../src/domain/regionConfirmation';
import { SENIOR_SCREENS, SENIOR_ROUTE_SCREENS, seniorScreen } from '../src/domain/seniorNavigation';
import { SCREENS } from '../src/domain/screenHistory';
import { RegionConfirmation } from '../src/components/RegionConfirmation';
import { nearestQueryRegion } from '../src/domain/nationalRegions';
const noop = () => {};

test('senior mode keeps three primary destinations and permits route/map continuation and direct reporting', () => {
  assert.deepEqual(SENIOR_SCREENS, ['home','map','shelter']);
  assert.deepEqual(SENIOR_ROUTE_SCREENS,['route','nav','report']);
  for (const screen of SCREENS) assert.equal(seniorScreen(screen), [...SENIOR_SCREENS,...SENIOR_ROUTE_SCREENS].includes(screen) ? screen : 'home');
});
for (const address of [undefined, '', '주소 확인 불가', '선택 위치 · 주소 확인 중', '경남 거제시 · 기본 조회 위치', '현재 위치 · 주소 미확인']) {
  test(`GPS confirmation rejects unavailable or default region: ${address}`, () => assert.equal(gpsRegionLabel(address), null));
}
test('GPS confirmation preserves the returned address without guessing a nearby district', () => {
  assert.equal(gpsRegionLabel('  서울특별시 종로구  '), '서울특별시 종로구');
});
test('default/manual confirmation explicitly distinguishes a representative point from GPS', () => {
  const html = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'거제시 기본 조회 지점',onConfirm:noop,onChange:noop,onClose:noop}));
  assert.match(html,/이 지역을 살펴볼까요/);assert.match(html,/GPS로 확인한 내 위치는 아니/);
  assert.match(html,/네, 이 위치로 볼래요/);assert.match(html,/다른 지역 검색하기/);
});
test('unknown GPS name cannot be confirmed and still offers manual/retry paths', () => {
  const html = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'지역 이름 미확인',gps:true,available:false,onConfirm:noop,onChange:noop,onGps:noop,onClose:noop}));
  assert.match(html,/disabled=""/);assert.match(html,/지역 이름을 확인하지 못/);assert.match(html,/GPS로 현재 위치 다시 찾기/);assert.match(html,/다른 지역 검색하기/);
});
test('brand slogan appears only on the first-visit confirmation, not on later region changes', () => {
  const first = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'경남 거제시',brand:true,onConfirm:noop,onChange:noop,onClose:noop}));
  assert.match(first,/introduction-brand/);assert.match(first,/우리 동네 침수 위험 알림/);
  const later = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'경남 거제시',onConfirm:noop,onChange:noop,onClose:noop}));
  assert.doesNotMatch(later,/introduction-brand|우리 동네 침수 위험 알림/);
});
test('GPS confirmation waits while the name is resolving and falls back to a nearby grid point when geocoding fails', () => {
  const pending = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'지역 이름 확인 중',gps:true,pending:true,onConfirm:noop,onChange:noop,onGps:noop,onClose:noop}));
  assert.match(pending,/이름 확인 중/);assert.match(pending,/disabled=""/);assert.doesNotMatch(pending,/확인하지 못했어요/);
  const near = nearestQueryRegion({lat:35.8242,lng:127.1480});
  assert.ok(near);assert.match(near!.label,/전북특별자치도 전주시/);assert.ok(near!.distanceKm<10);
  assert.equal(nearestQueryRegion({lat:30,lng:120}),undefined);
  assert.equal(nearestQueryRegion({lat:NaN,lng:127}),undefined);
  const fallback = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:`${near!.label} 근처`,gps:true,hint:'GPS 현재 위치 · 주소 조회 실패',onConfirm:noop,onChange:noop,onGps:noop,onClose:noop}));
  assert.match(fallback,/전주시\S* 근처/);assert.match(fallback,/주소 조회 실패/);assert.doesNotMatch(fallback,/disabled=""/);
});
test('region name HTML is escaped', () => {
  const html = renderToStaticMarkup(React.createElement(RegionConfirmation, {label:'<script>bad()</script>',onConfirm:noop,onChange:noop,onClose:noop}));
  assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);
});
