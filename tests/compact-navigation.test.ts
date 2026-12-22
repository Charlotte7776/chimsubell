import React from 'react';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {ContentTabs} from '../src/components/ContentTabs';
import {CurrentSituation} from '../src/components/CurrentSituation';
import {OfficialAlertNotice} from '../src/components/OfficialAlertNotice';
const render=(value:string)=>renderToStaticMarkup(React.createElement(ContentTabs,{label:'홈 정보',value,onChange:()=>{},items:[{id:'situation',label:'내 지역 상황',content:'상황 내용'},{id:'observations',label:'핵심 관측지표',content:'관측 내용'}]}));
test('home tabs expose exactly one active panel and a linked, roving keyboard target',()=>{
 for(const key of ['situation','observations']){
  const html=render(key);assert.equal((html.match(/aria-selected="true"/g)||[]).length,1);assert.equal((html.match(/ hidden=""/g)||[]).length,1);
  assert.match(html,new RegExp(`id="[^"]*-${key}-tab"[^>]*aria-controls="[^"]*-${key}-panel"[^>]*tabindex="0"`));
 }
});
test('compact status retains elevated action when another source is still pending',()=>{
 const html=renderToStaticMarkup(React.createElement(CurrentSituation,{risk:{level:'위험',score:90,reason:'합성 시험',actions:['침수 구간에 들어가지 마세요.']},disclosure:{pending:true,badges:['도로 정보 미수신'],note:'미확인'}}));
 assert.match(html,/<h2>침수 위험!<\/h2>/);assert.match(html,/침수 구간에 들어가지 마세요/);assert.match(html,/도로 정보 미수신/);assert.doesNotMatch(html,/<details/);
});
test('compact low status retains safety qualification next to missing water data',()=>{
 const html=renderToStaticMarkup(React.createElement(CurrentSituation,{risk:{level:'낮음',score:0,reason:'합성 시험',actions:[]},disclosure:{pending:false,badges:['수위 미수신'],note:'미확인'}}));
 assert.match(html,/안전 판정이 아닙니다/);assert.match(html,/수위 미수신/);assert.doesNotMatch(html,/<h2>안전/);
});
test('compact official alert notice keeps unlinked status visible while explaining it on demand',()=>{
 const html=renderToStaticMarkup(React.createElement(OfficialAlertNotice,{compact:true}));
 assert.match(html,/<summary>.*공식 재난문자 미연계 · 현장 안내 우선<\/summary>/);assert.match(html,/발령 여부를 확인할 수 없습니다/);assert.doesNotMatch(html,/open=""/);
});
