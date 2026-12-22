// 11-11 시설 연계: 사건 주변 지하차도·지하주차장 확인 항목.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {facilityNote,facilityResults,pickFacilities,primaryRegion,reportCoordinates} from '../src/domain/facilityChecks';
import {FacilityLookup} from '../src/server/facilityLookup';
import {expiredAutoIncident} from '../src/domain/incidentRules';

test('report coordinates and primary region are read from the incident region text',()=>{
  assert.deepEqual(reportCoordinates('제보 좌표 34.8806, 128.6211'),{lat:34.8806,lng:128.6211});
  assert.equal(reportCoordinates('경상남도 거제시'),null);
  assert.equal(primaryRegion('경상남도 거제시, 경상남도 통영시'),'경상남도 거제시');
  assert.equal(primaryRegion('제보 좌표 34.8806, 128.6211'),'');
  assert.equal(primaryRegion('지역 미확인'),'');
});

test('only real underpass/parking names inside the radius are kept, nearest first, without duplicates',()=>{
  const center={lat:34.8806,lng:128.6211};
  const picked=pickFacilities('지하차도',[
    {name:'고현 지하차도',address:'경남 거제시 고현동',lat:34.8820,lng:128.6220,source:'kakao'},
    {name:'고현지하차도',address:'경남 거제시 고현동',lat:34.8821,lng:128.6221,source:'official'},
    {name:'고현지하차도 버스정류장',address:'경남 거제시',lat:34.8807,lng:128.6212,source:'kakao'},
    {name:'먼지하차도',address:'경남 통영시',lat:34.95,lng:128.70,source:'kakao'},
    {name:'제1지하차도교차로',address:'부산 동구',lat:34.8808,lng:128.6213,source:'kakao'},
    {name:'고현시장',address:'경남 거제시',lat:34.8806,lng:128.6211,source:'kakao'},
  ],{center});
  assert.deepEqual(picked.map(p=>p.name),['고현 지하차도']);
  assert.ok(picked[0].distanceM!>0&&picked[0].distanceM!<300);
  const parking=pickFacilities('지하주차장',[{name:'OO아파트 지하주차장',address:'x',lat:34.8810,lng:128.6215,source:'kakao'},{name:'OO아파트 지하주차장 입구 편의점',address:'x',lat:34.8810,lng:128.6215,source:'kakao'}],{center});
  assert.equal(parking.length,1);
  // 위치 없이 지역만 알면 주소에 시·군 이름이 있어야 한다.
  const byRegion=pickFacilities('지하차도',[{name:'A지하차도',address:'경남 거제시 a',lat:34.9,lng:128.6,source:'kakao'},{name:'B지하차도',address:'부산 동구',lat:35.1,lng:129.0,source:'kakao'}],{region:'경상남도 거제시'});
  assert.deepEqual(byRegion.map(p=>p.name),['A지하차도']);
});

test('facility check notes round-trip through incident history',()=>{
  const note=facilityNote({kind:'지하차도',name:'고현 지하차도'},'통제 확인됨');
  assert.equal(note,'시설 확인 · 지하차도 고현 지하차도 · 통제 확인됨');
  const results=facilityResults({history:[{at:'2026-11-11T00:00:00Z',actor:'담당',note,state:'new'}]});
  assert.equal(results['지하차도:고현지하차도'].result,'통제 확인됨');
});

test('a facility note counts as a human touch, so the incident is not auto-closed',()=>{
  const base={source:'rain' as const,state:'new' as const,observedAt:'2026-11-11T00:00:00Z',synthetic:false};
  const later=Date.parse('2026-11-11T05:00:00Z');
  assert.equal(expiredAutoIncident({...base,history:[{}]},later),true);
  assert.equal(expiredAutoIncident({...base,history:[{},{}]},later),false);
});

test('lookup uses report coordinates, alert places, or region name search in that order',async()=>{
  const calls:string[]=[];
  const lookup=new FacilityLookup({
    search:async(query,near)=>{calls.push(near?`${query}@${near.radius}`:query);return query.includes('지하주차장')?[{name:'가 지하주차장',address:'거제시',lat:34.881,lng:128.6215,source:'kakao'}]:[{name:'고현지하차도',address:'경남 거제시',lat:34.8815,lng:128.622,source:'kakao'}];},
    alertPlaces:id=>id==='a1'?[{name:'판교로',lat:37.39,lng:127.11}]:undefined,
    officialUnderpasses:async()=>[{name:'공식지하차도',region:'경상남도 거제시',lat:34.8808,lng:128.6213}],
  });
  const fromReport=await lookup.forIncident({id:'1',key:'report:x',regionName:'제보 좌표 34.8806, 128.6211',updatedAt:''});
  assert.equal(fromReport.center?.basis,'report');
  assert.deepEqual(fromReport.items.map(i=>i.name),['공식지하차도','고현지하차도','가 지하주차장']);
  assert.equal(fromReport.items[0].source,'official');
  assert.equal(lookup.center({key:'alert:a1',regionName:'경기도 성남시'})?.basis,'alert-place');
  calls.length=0;
  const fromRegion=await lookup.forIncident({id:'2',key:'warning:y',regionName:'경상남도 거제시',updatedAt:''});
  assert.equal(fromRegion.center,null);assert.deepEqual(calls,['경상남도 거제시 지하차도'],'지역만 알면 지하주차장은 검색하지 않는다');
  assert.ok(fromRegion.items.some(i=>i.source==='official'));
  calls.length=0;await lookup.forIncident({id:'2',key:'warning:y',regionName:'경상남도 거제시',updatedAt:''});
  assert.equal(calls.length,0,'6시간 캐시');
  const failing=new FacilityLookup({search:async()=>{throw Error('down');}});
  const empty=await failing.forIncident({id:'3',key:'report:z',regionName:'제보 좌표 34.8806, 128.6211',updatedAt:''});
  assert.equal(empty.items.length,0);assert.equal(empty.steps.length,2,'검색이 실패해도 일반 확인 항목은 남는다');
});
