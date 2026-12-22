// 11-12 대피시설 전화번호: 카카오 장소 정보에서 이름·거리가 맞을 때만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pickPhone,ShelterPhones} from '../src/server/shelterPhones';

test('picks only a nearby place whose name matches, and never guesses between different numbers',()=>{
  assert.equal(pickPhone('거제시실내체육관',[{name:'거제시실내체육관',phone:'055-639-0000',distanceM:20}])?.phone,'055-639-0000');
  assert.equal(pickPhone('고현동주민센터',[{name:'고현동 행정복지센터',phone:'055-639-1111',distanceM:40}])?.phone,'055-639-1111','행정복지센터=주민센터');
  assert.equal(pickPhone('거제시실내체육관',[{name:'고현 편의점',phone:'055-111-2222',distanceM:10}]),null,'이름 다르면 버림');
  assert.equal(pickPhone('거제시실내체육관',[{name:'거제시실내체육관',phone:'055-639-0000',distanceM:900}]),null,'300m 밖은 버림');
  assert.equal(pickPhone('거제시실내체육관',[{name:'거제시실내체육관',phone:'',distanceM:5}]),null,'번호 없음');
  assert.equal(pickPhone('서문경로당',[{name:'서문경로당 2호',phone:'055-1',distanceM:5}]),null,'번호 형식 확인');
  assert.equal(pickPhone('반다비',[{name:'반다비체육센터 수영장',phone:'055-1-1',distanceM:5}]),null);
  assert.equal(pickPhone('반다비체육센터',[{name:'반다비체육센터 수영장',phone:'055-639-2000',distanceM:5},{name:'반다비체육센터 헬스장',phone:'055-639-3000',distanceM:6}]),null,'서로 다른 번호면 고르지 않음');
});

test('attach fills empty phones with source, caches results, and does not override a registered phone',async()=>{
  let calls=0;const phones=new ShelterPhones(join(mkdtempSync(join(tmpdir(),'phones-')),'p.json'),async q=>{calls++;return q==='거제시실내체육관'?[{name:'거제시실내체육관',phone:'055-639-0000',distanceM:10}]:[];});
  const items=[{id:'a',name:'거제시실내체육관',lat:34.88,lng:128.62,phone:''},{id:'b',name:'없는시설',lat:34.88,lng:128.62,phone:''},{id:'c',name:'기존번호',lat:34.88,lng:128.62,phone:'055-000-0000'}];
  const out=await phones.attach(items);
  assert.equal(out[0].phone,'055-639-0000');assert.equal(out[0].phoneSource,'카카오 장소 정보');
  assert.equal(out[1].phone,'');assert.equal(out[2].phone,'055-000-0000');assert.equal(out[2].phoneSource,undefined);
  await phones.attach(items);assert.equal(calls,3,'찾음·못 찾음 모두 캐시');
});
