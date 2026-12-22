// 11-11 다른 지역 실시간 시연 바로가기.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LIVE_DEMO_REGIONS,liveDemoRegion} from '../src/control/liveDemoRegions';
import {regionAtReference,nearestQueryRegion} from '../src/domain/nationalRegions';

test('every demo region resolves to an official reference point inside Korea and maps back to its district',()=>{
  assert.deepEqual(LIVE_DEMO_REGIONS.map(r=>r.id),['geoje','osong','choryang','pohang','gwanak','seocho']);
  for(const r of LIVE_DEMO_REGIONS){
    assert.ok(r.lat>33&&r.lat<39&&r.lng>124&&r.lng<132,r.id);
    const region=regionAtReference(r)??nearestQueryRegion(r,10)?.region;assert.ok(region,`${r.id} 지역 역조회`);
  }
  assert.equal(liveDemoRegion('osong')?.code,'4311325000');assert.equal(liveDemoRegion('nope'),null);
});

test('demo regions with a replay link point at a real replay event',()=>{
  const bundle=JSON.parse(readFileSync('public/data/incident-replay.v1.json','utf8')) as {events:{id:string}[]};
  const ids=new Set(bundle.events.map(e=>e.id));
  for(const r of LIVE_DEMO_REGIONS)if(r.replayEvent)assert.ok(ids.has(r.replayEvent),r.replayEvent);
  assert.equal(LIVE_DEMO_REGIONS.filter(r=>r.replayEvent).length,5);
});
