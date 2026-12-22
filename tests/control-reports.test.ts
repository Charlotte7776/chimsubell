import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {demoReviews,reviewDemo,filterDemoReports} from '../src/control/reportFixtures';
import {ControlReviews} from '../src/control/ControlReviews';

test('report review preserves the original citizen statement and appends audit history',()=>{
 const rows=demoReviews('전주 완산구');
 const snapshot=JSON.stringify(rows);
 const checking=reviewDemo(rows,rows[0].id,'확인 중','  위치를 대조 중  ');
 const done=reviewDemo(checking,rows[0].id,'검토 완료','관찰 내용만 확인. 수심 미확인.');
 assert.equal(done[0].description,rows[0].description);
 assert.deepEqual(done[0].history.map(h=>h.state),['대기','확인 중','검토 완료']);
 assert.equal(done[0].history[1].note,'위치를 대조 중');
 assert.equal(JSON.stringify(rows),snapshot);
 assert.equal(done[1],rows[1]);
 assert.equal('approved' in done[0],false);
});
test('invalid review actions never change records',()=>{
 const rows=demoReviews('양평군');
 for(const [id,state,note] of [[rows[0].id,'보류','  '],[rows[0].id,'검토 완료','x'.repeat(201)],['real-report-1','검토 완료','확인'],['demo-missing','검토 완료','확인'],[rows[0].id,'승인','확인']]){
  assert.equal(reviewDemo(rows,id,state as any,note),rows);
 }
});
test('combined status/type/location filters follow review changes without deleting records',()=>{
 const rows=demoReviews('양평군');
 assert.equal(filterDemoReports(rows,'대기','침수','양평군').length,1);
 assert.equal(filterDemoReports(rows,'보류','침수','').length,0);
 const next=reviewDemo(rows,rows[0].id,'보류','범위 추가 확인');
 assert.equal(filterDemoReports(next,'대기','','').length,1);
 assert.equal(filterDemoReports(next,'보류','침수','물').length,1);
 assert.equal(next.length,3);
 assert.equal(filterDemoReports(next,'','','거제').length,0);
});
test('local report screen labels fictional evidence and contains no facility review item',()=>{
 const html=renderToStaticMarkup(React.createElement(ControlReviews,{region:'전주 완산구'}));
 assert.match(html,/가상 사례/);
 assert.match(html,/실제 사진 아님/);
 assert.match(html,/기관 전달을 뜻하지 않습니다/);
 assert.match(html,/시장 앞 횡단보도/);
 assert.doesNotMatch(html,/시연 체육관|시설 확인|등록 정원/);
});
