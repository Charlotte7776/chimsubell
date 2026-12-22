import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {FIRST_VISIT_KEY, shouldIntroduceLocation, rememberIntroduction} from '../src/domain/firstVisit';
import {LocationIntroductionView} from '../src/components/LocationIntroduction';
import {queryLocationLabel} from '../src/components/queryLocationLabel';
import {HomeRiskCard} from '../src/components/HomeRiskCard';
import {readFileSync} from 'node:fs';
const noop=()=>{};
test('first visit is shown when missing or corrupt; only exact seen value dismisses it',()=>{
 for(const value of [null,'','true','false','approved','{}'])assert.equal(shouldIntroduceLocation({getItem:()=>value}),true);
 assert.equal(shouldIntroduceLocation({getItem:()=> 'seen'}),false);
});
test('blocked appearance storage remains usable',()=>{
 assert.equal(shouldIntroduceLocation(),true);assert.equal(shouldIntroduceLocation({getItem:()=>{throw Error();}}),true);
 assert.doesNotThrow(()=>rememberIntroduction({setItem:()=>{throw Error();}}));
});
test('introduction stores only a viewed flag, never position or consent',()=>{
 const writes:unknown[]=[];rememberIntroduction({setItem:(k,v)=>writes.push([k,v])});assert.deepEqual(writes,[[FIRST_VISIT_KEY,'seen']]);
});
test('first visit has current-location and manual paths and explains separate consent',()=>{
 const html=renderToStaticMarkup(React.createElement(LocationIntroductionView,{onGps:noop,onManual:noop,onClose:noop}));
 for(const label of ['현재 위치로 확인','지역 직접 선택','동의한 뒤','위치를 허용하지 않아도','개방·빈자리는 별도 확인'])assert.ok(html.includes(label));
});
test('cancelled or failed GPS offers manual selection as primary action',()=>{
 const html=renderToStaticMarkup(React.createElement(LocationIntroductionView,{fallback:true,onGps:noop,onManual:noop,onClose:noop}));
 assert.match(html,/취소했어요/);assert.ok(html.indexOf('지역 직접 선택')<html.indexOf('현재 위치 다시 확인'));
});
test('preset address failure is labelled as a query point, never inferred GPS',()=>{
 assert.equal(queryLocationLabel({lat:34.8806,lng:128.6211,address:'주소 확인 불가'}),'거제시 기본 조회 지점');
 assert.equal(queryLocationLabel({lat:34.88,lng:128.62,address:'주소 확인 불가'},true),'현재 위치 · 주소 미확인');
 assert.equal(queryLocationLabel({lat:34.88,lng:128.62}),'선택한 조회 지점 · 주소 미확인');
 assert.equal(queryLocationLabel({lat:34.88,lng:128.62,address:'합성 위치'}),'합성 위치');
});
test('elevated risk action is retained during a partial-source refresh',()=>{
 const html=renderToStaticMarkup(React.createElement(HomeRiskCard,{risk:{level:'위험',score:90,coverage:70,reason:'합성 시험',actions:['침수·통제 구간에 들어가지 마세요.']},disclosure:{pending:true,badges:['강수 조회 중'],note:'최신 일부 미확인'},lastUpdated:'시험'}));
 assert.match(html,/침수·통제 구간에 들어가지 마세요/);assert.match(html,/강수 조회 중/);
});
test('standard five destinations remain alongside explicit simplified senior destinations',()=>{
 const nav=readFileSync('src/components/BottomNavigation.tsx','utf8');
 for(const id of ['home','map','route','shelter','more'])assert.ok(nav.includes("id: '"+id+"'"));
 assert.doesNotMatch(nav,/navItems\.filter|bottom-0/);
 const app=readFileSync('src/App.tsx','utf8');assert.ok(app.indexOf('<BottomNavigation />')<app.indexOf('id="citizen-content"'));
});
