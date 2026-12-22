import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordScreenNavigation,screenFromUrl,urlForScreen} from '../src/domain/screenHistory';
const origin='https://rainpath-133-186-222-227.sslip.io/';
test('Android/browser back can restore screen IDs without reloading the app',()=>{
  assert.equal(screenFromUrl(origin),'home');
  assert.equal(screenFromUrl(urlForScreen(origin,'map')),'map');
  assert.equal(screenFromUrl(urlForScreen(origin,'shelter')),'shelter');
  assert.equal(screenFromUrl(origin+'?screen=not-a-screen'),'home');
});
test('screen navigation preserves scenario parameters, host and path',()=>{
  const url=new URL(urlForScreen(origin+'?training=2&scenario=호우주의보','route'));
  assert.equal(url.origin,new URL(origin).origin);
  assert.equal(url.pathname,'/');
  assert.equal(url.searchParams.get('training'),'2');
  assert.equal(url.searchParams.get('scenario'),'호우주의보');
  assert.equal(url.searchParams.get('screen'),'route');
  assert.equal(new URL(urlForScreen(url.href,'home')).searchParams.has('screen'),false);
});
test('history holds only a screen marker and never duplicates the same destination',()=>{
  const writes:unknown[][]=[];
  const push=(...args:unknown[])=>writes.push(args);
  assert.equal(recordScreenNavigation(origin,'home',push),false);
  assert.equal(recordScreenNavigation(origin,'route',push),true);
  assert.deepEqual(writes[0][0],{rainpathScreen:'route'});
  assert.equal(writes.length,1);
  assert.equal(recordScreenNavigation(urlForScreen(origin,'route'),'route',push),false);
  assert.equal(writes.length,1);
});
test('invalid screen identifiers cannot be recorded as navigation targets',()=>{
  assert.throws(()=>urlForScreen(origin,'https://evil.example/' as any));
});
