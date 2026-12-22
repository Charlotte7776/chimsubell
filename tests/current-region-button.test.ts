import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CurrentRegionButton} from '../src/components/CurrentRegionButton';

test('location invitation is accessible and does not request GPS on render',()=>{
 let opened=0;
 const html=renderToStaticMarkup(React.createElement(CurrentRegionButton,{onClick:()=>opened++}));
 assert.equal(opened,0);
 assert.match(html,/type="button"/);
 assert.match(html,/aria-label="현재 지역 확인"/);
 assert.match(html,/data-attention="on"/);
 assert.doesNotMatch(html,/disabled=/);
});
test('confirmed or busy location does not invite repeated location requests',()=>{
 for(const props of [{confirmed:true},{busy:true}]){
  const html=renderToStaticMarkup(React.createElement(CurrentRegionButton,{...props,onClick:()=>{}}));
  assert.match(html,/data-attention="off"/);
  if('busy' in props){assert.match(html,/disabled=/);assert.match(html,/aria-busy="true"/);assert.match(html,/위치 확인 중/);}
 }
});
test('senior region card keeps its label and content within one button',()=>{
 const html=renderToStaticMarkup(React.createElement(CurrentRegionButton,{onClick:()=>{},label:'지역 확인·바꾸기',className:'senior-location',children:React.createElement('strong',null,'경남 거제시')}));
 assert.equal((html.match(/<button/g)||[]).length,1);
 assert.match(html,/aria-label="지역 확인·바꾸기"/);assert.match(html,/<strong>경남 거제시<\/strong>/);
});
