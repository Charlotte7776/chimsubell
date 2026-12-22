import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queryRegions,regionProvinces,regionDistricts,regionTowns,koreanNameOrder} from '../src/domain/nationalRegions';
import {QUICK_QUERY_LOCATIONS} from '../src/domain/queryLocations';
import {kakaoMapWalkUrl,kakaoMapWalkFallbackUrl} from '../src/domain/navigationHandoff';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AppContext} from '../src/AppContext';
import {QueryLoadNotice} from '../src/components/QueryLoadNotice';
import {CitizenReport} from '../src/components/CitizenReport';
test('every province district and town picker sorts Korean names without dropping source rows',()=>{
 const ids=new Set<string>();
 // 11-01 가족 피드백: 시·도는 행정 표준 순서(서울 … 경기 → 강원 …).
 assert.equal(regionProvinces[0],'서울특별시');assert.ok(regionProvinces.indexOf('경기도')<regionProvinces.indexOf('강원특별자치도'));assert.equal(regionProvinces.length,new Set(regionProvinces).size);
 for(const p of regionProvinces){
  const ds=regionDistricts(p);assert.deepEqual(ds,[...ds].sort(koreanNameOrder));
  for(const d of ['',...ds]){const rows=regionTowns(p,d),names=rows.map(r=>r.town).filter(Boolean);assert.deepEqual(names,[...names].sort(koreanNameOrder));rows.forEach(r=>ids.add(r.code));}
 }
 assert.equal(ids.size,new Set(queryRegions.map(r=>r.code)).size);
});
test('three quick locations preserve the full nationwide list',()=>{assert.equal(QUICK_QUERY_LOCATIONS.length,3);assert.equal(new Set(QUICK_QUERY_LOCATIONS.map(r=>r.label)).size,3);assert(queryRegions.some(r=>r.district.startsWith('천안시')));});
test('both official walking links are FOOT and destination-only, with no user location',()=>{
 const d={name:'공개 시설 시험',lat:35.83,lng:127.12};
 for(const link of [kakaoMapWalkUrl(d),kakaoMapWalkFallbackUrl(d)]){const u=new URL(link);assert.equal(u.searchParams.get('by'),'foot');assert.equal(u.searchParams.get('ep'),'35.83,127.12');assert.equal(u.searchParams.has('sp'),false);assert.equal(u.searchParams.size,2);}
 assert.throws(()=>kakaoMapWalkUrl({...d,lat:NaN}));
});
test('loading is visible to sighted and screen-reader users, and absent when settled or synthetic',()=>{
 const render=(value:any)=>renderToStaticMarkup(React.createElement(AppContext.Provider,{value},React.createElement(QueryLoadNotice)));
 const idle={location:false,weather:false,river:false,radar:false,shelters:false,traffic:false};
 const base={demoState:'평상시',trainingStep:null,gpsLoading:false,isLiveLoading:true,liveLoadingSources:{...idle,weather:true}};
 assert.match(render(base),/role="status"/);assert.match(render(base),/선택 지역의 정보를 불러오는 중/);
 assert.equal(render({...base,isLiveLoading:false,liveLoadingSources:idle}),'');assert.equal(render({...base,demoState:'침수위험'}),'');
 // 11-30: 참고 자료(레이더·대피시설)만 남았으면 띠를 내린다.
 assert.equal(render({...base,liveLoadingSources:{...idle,radar:true,shelters:true}}),'');
});
test('synthetic report allows reviewing fields but never enables real submission',()=>{
 const value={demoState:'침수위험',trainingStep:null,mockData:{userLocation:{lat:35,lng:127,address:'공개 시험 지점'}},navigate:()=>{},community:{reviewEnabled:true},communityError:null};
 const html=renderToStaticMarkup(React.createElement(AppContext.Provider,{value:value as any},React.createElement(CitizenReport)));
 assert.match(html,/<textarea/);assert.match(html,/button class="primary-button" disabled/);assert.match(html,/시연 입력/);assert(html.indexOf('상황 종류')<html.indexOf('제보 이용·보관 안내'));
});
