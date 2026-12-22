import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadKakaoNavigation,requestKakaoNavigation,KAKAO_NAVI_SDK} from '../src/services/kakaoNavigation';

test('navigator loading is deduplicated, failure is retryable, and only explicit start sends a destination',async()=>{
 const saved={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};
 let configOk=false,fetches=0,scripts=0,starts:any[]=[],initializations=0,initialized=false;
 try{
  globalThis.window={} as any;
  globalThis.fetch=(async()=>{fetches++;return {ok:configOk,json:async()=>({kakaoMapKey:'TEST-ONLY-NOT-A-KEY'})};}) as any;
  // The official SDK exposes Navi only after init; pre-initialized mocks hide this failure.
  globalThis.document={createElement:()=>({remove(){}}),head:{appendChild(script:any){scripts++;assert.equal(script.src,KAKAO_NAVI_SDK.url);assert.equal(script.integrity,KAKAO_NAVI_SDK.integrity);assert.equal(script.crossOrigin,'anonymous');queueMicrotask(()=>{window.Kakao={isInitialized:()=>initialized,init:()=>{initialized=true;initializations++;window.Kakao!.Navi={start:options=>{starts.push(options);}};}} as any;script.onload();});}}} as any;
  assert.throws(()=>requestKakaoNavigation({name:'시험',lat:34.88,lng:128.62}),/준비/);
  const failed=loadKakaoNavigation();assert.equal(loadKakaoNavigation(),failed);await assert.rejects(failed,/설정/);assert.equal(scripts,0);
  configOk=true;const first=loadKakaoNavigation();assert.equal(loadKakaoNavigation(),first);await first;
  assert.equal(fetches,2);assert.equal(scripts,1);assert.equal(initializations,1);assert.equal(starts.length,0);
  requestKakaoNavigation({name:'시험 시설',lat:34.88,lng:128.62});assert.deepEqual(starts,[{name:'시험 시설',x:128.62,y:34.88,coordType:'wgs84'}]);
  await loadKakaoNavigation();assert.equal(scripts,1);assert.equal(initializations,1);
 }finally{globalThis.window=saved.window;globalThis.document=saved.document;globalThis.fetch=saved.fetch;}
});
