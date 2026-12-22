import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RequestSession} from '../src/services/requestSession';
import {gpsCoordinates} from '../src/domain/gpsLocation';

test('lock invalidates all private requests and aborts their transport',()=>{
  const session=new RequestSession(),a=session.begin(),b=session.begin();
  assert.ok(a.isCurrent()&&b.isCurrent());session.invalidate();
  assert.ok(a.signal.aborted&&b.signal.aborted);assert.ok(!a.isCurrent()&&!b.isCurrent());
});
test('a stale response ignored by transport cannot commit after a lock',async()=>{
  const session=new RequestSession(),scope=session.begin();let resolve!:(s:string)=>void,visible='locked';
  const response=new Promise<string>(r=>resolve=r).then(value=>{if(scope.isCurrent())visible=value;});
  session.invalidate();resolve('synthetic-private-report');await response;assert.equal(visible,'locked');
});
test('new authentication accepts only the current session response',async()=>{
  const session=new RequestSession(),old=session.begin();session.invalidate();const current=session.begin();
  assert.equal(old.isCurrent(),false);assert.equal(current.isCurrent(),true);
  current.dispose();assert.equal(current.isCurrent(),false);
});
test('manual location changes invalidate a pending GPS completion',()=>{
  const gps=new RequestSession(),pending=gps.begin();gps.invalidate();
  let location='manual-preset';if(pending.isCurrent())location='old-gps';assert.equal(location,'manual-preset');
});
for(const [latitude,longitude] of [[NaN,128.6],[34.8,NaN],[Infinity,128.6],[34.8,-Infinity],[31.9,128.6],[39.1,128.6],[34.8,123.9],[34.8,132.1]])
  test(`GPS rejects nonfinite/out-of-service coordinates ${String(latitude)},${String(longitude)}`,()=>assert.throws(()=>gpsCoordinates({latitude,longitude}),/유효한 대한민국 위치/));
test('GPS accepts a public synthetic test point without changing its value',()=>assert.deepEqual(gpsCoordinates({latitude:34.88,longitude:128.62}),{lat:34.88,lng:128.62}));
