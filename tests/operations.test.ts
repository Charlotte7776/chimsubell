import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OperationsStore, validateReport, validateFacilityCheck, validateControl } from '../src/server/operationsStore';
import { applyFacilityCheck, applyFacilityRouteGate, communityIsFresh, facilityEvidenceLines, routeDestination } from '../src/domain/operations';
import { rankShelters } from '../src/domain/shelter';
import { selectRoute } from '../src/domain/routing';
import type { RouteCandidate, Shelter } from '../src/types';

const now = Date.parse('2026-10-15T12:00:00Z'), iso = (offset=0)=>new Date(now+offset).toISOString();
const report = {type:'침수',lat:34.88,lng:128.62,description:'합성 동작시험: 도로 가장자리 물 고임',observedAt:iso(),consent:true};
const review = {state:'approved',summary:'합성 동작시험 위험 지점',source:'자동시험 전용 확인 근거'};
const shelter: Shelter = {id:'fixture-shelter',name:'합성 시험 시설',lat:34.88,lng:128.62,distance:1,estimatedTimeDrive:0,estimatedTimeWalk:0,capacity:100,capacityAvailable:false,isHigherGround:false,wheelchairAccessible:false,status:'운영정보 미제공',phone:''};
const facility = {shelterId:shelter.id,operation:'open',remainingPlaces:7,access:'accessible',checkedAt:iso(),expiresAt:iso(60000),source:'합성 시설 확인 근거'};
const control = {id:'test-control',synthetic:false,historical:false,availableAt:iso(),validFrom:iso(),validUntil:iso(60000),sourceUrl:'https://www.geoje.go.kr/',license:'시험 전용: 실제 공식 자료 아님',zone:{name:'합성 통제 도형',type:'통제',lat:34.88,lng:128.62,geometryKind:'line',footprint:{type:'LineString',coordinates:[[128.619,34.88],[128.621,34.88]]}}};
async function withStore(fn:(store:OperationsStore,path:string,setClock:(time:number)=>void)=>Promise<void>) {
  const directory=await mkdtemp(join(tmpdir(),'rainpath-ops-test-'));let clock=now;const path=join(directory,'state.json');
  try{await fn(new OperationsStore(path,()=>clock),path,value=>{clock=value;});}finally{await rm(directory,{recursive:true,force:true});}
}
test('pending reports remain private; approval publishes only summary and expires without writes',async()=>withStore(async(store,path,setClock)=>{
  const receipt=await store.submit(report);assert.equal(receipt.state,'pending');assert.equal((await store.publicSnapshot()).hazards.length,0);
  await store.review(receipt.id,review);const published=await store.publicSnapshot();assert.equal(published.hazards.length,1);assert.equal(published.hazards[0].name,review.summary);assert.ok(!JSON.stringify(published).includes(report.description));
  const before=await readFile(path,'utf8');setClock(now+2*3600000);assert.equal((await store.publicSnapshot()).hazards.length,0);assert.equal(await readFile(path,'utf8'),before);
}));
test('withdrawn and rejected reports cannot be silently re-approved',async()=>withStore(async(store)=>{
  for(const state of ['rejected','withdrawn']){const item=await store.submit(report);await store.review(item.id,{...review,state});await assert.rejects(store.review(item.id,review),/다시 승인/);}
  assert.equal((await store.publicSnapshot()).hazards.length,0);
}));
test('approved report withdrawal removes it from routing immediately',async()=>withStore(async(store)=>{
  const item=await store.submit(report);await store.review(item.id,review);await store.review(item.id,{...review,state:'withdrawn'});assert.equal((await store.publicSnapshot()).hazards.length,0);
}));
test('expired report cannot be approved and future/outdated/missing-consent reports fail',async()=>withStore(async(store,_path,setClock)=>{
  const item=await store.submit(report);setClock(now+2*3600000);await assert.rejects(store.review(item.id,review),/만료/);
  for(const body of [{...report,consent:false},{...report,lat:0},{...report,lat:'34.88'},{...report,observedAt:iso(1)},{...report,observedAt:iso(-3*3600000)},{...report,observedAt:'2026-10-15T12:00:00'}])assert.throws(()=>validateReport(body,now));
}));
test('report text blocks contact details, links, HTML and excessive size',()=>{
  for(const description of ['연락 010-1234-5678','이메일 a@example.org','참조 https://example.org','<script>alert(1)</script>','x'.repeat(501)])assert.throws(()=>validateReport({...report,description},now));
});
test('serialized concurrent submissions survive restart with unique identifiers',async()=>withStore(async(store,path)=>{
  const items=await Promise.all(Array.from({length:12},()=>store.submit(report)));assert.equal(new Set(items.map(x=>x.id)).size,12);
  const reloaded=new OperationsStore(path,()=>now);assert.equal((await reloaded.operatorSnapshot()).reports.length,12);
}));
test('broken or structurally invalid store fails closed rather than becoming an empty safe list',async()=>withStore(async(store,path)=>{
  await writeFile(path,'not-json');await assert.rejects(store.publicSnapshot(),/저장소/);
  await writeFile(path,JSON.stringify({version:1,revision:0,reports:[{}],facilities:[],controls:[]}));await assert.rejects(store.submit(report),/저장소/);
}));
test('7-day retention is pruned on the next successful write, not counted as negative flood truth',async()=>withStore(async(store,_path,setClock)=>{
  await store.submit(report);setClock(now+8*86400000);assert.equal((await store.operatorSnapshot()).reports.length,0);
  await store.submit({...report,observedAt:iso(8*86400000)});assert.equal((await store.operatorSnapshot()).reports.length,1);
}));
test('facility remaining spaces never overwrite registered capacity and are explicitly as-of',()=>{
  const result=applyFacilityCheck(shelter,validateFacilityCheck(facility,now),now);assert.equal(result.capacity,100);assert.equal(result.operationalEvidence?.remainingPlaces,7);
  assert.match(facilityEvidenceLines(result,now).join(' '),/확인 시점 남은 자리 7명/);
  assert.equal(applyFacilityCheck(shelter,result.operationalEvidence,now+60000).status,'운영정보 미제공');
});
test('closed/full/inaccessible facilities are excluded; unknown capacity is not zero',()=>{
  for(const patch of [{operation:'closed',remainingPlaces:null},{remainingPlaces:0},{access:'blocked'}]){
    const result=applyFacilityCheck(shelter,validateFacilityCheck({...facility,...patch},now),now);assert.equal(rankShelters([result],[],now)[0].eligible,false);
  }
  const unknown=applyFacilityCheck(shelter,validateFacilityCheck({...facility,remainingPlaces:null},now),now);assert.equal(rankShelters([unknown],[],now)[0].eligible,true);
});
test('facility checks reject future, expired, unlimited or contradictory values',()=>{
  for(const patch of [{checkedAt:iso(1000)},{expiresAt:iso()},{expiresAt:iso(25*3600000)},{remainingPlaces:-1},{remainingPlaces:1.5},{operation:'closed'},{entrance:{lat:null,lng:128.62}}])assert.throws(()=>validateFacilityCheck({...facility,...patch},now));
});
test('verified facility entrance becomes destination, not an invented centre-to-entry route',()=>{
  const check=validateFacilityCheck({...facility,entrance:{lat:34.881,lng:128.621}},now),result=applyFacilityCheck(shelter,check,now);
  assert.deepEqual(routeDestination(result,now),check.entrance);assert.deepEqual(routeDestination(result,now+60000),{lat:shelter.lat,lng:shelter.lng});
});
test('older facility updates do not replace newer checks',async()=>withStore(async(store)=>{
  await store.saveFacility(facility);await assert.rejects(store.saveFacility(facility),/最新|최신/);
}));
test('retention cleanup removes expired originals and a no-op cleanup does not invalidate routes',async()=>withStore(async(store,path,setClock)=>{
  await store.purgeRetainedRecords();assert.equal((await store.publicSnapshot()).revision,0);
  await store.submit(report);const revision=(await store.publicSnapshot()).revision;await store.purgeRetainedRecords();assert.equal((await store.publicSnapshot()).revision,revision);
  setClock(now+8*86400000);await store.purgeRetainedRecords();const saved=JSON.parse(await readFile(path,'utf8'));assert.equal(saved.reports.length,0);assert.ok(!JSON.stringify(saved).includes(report.description));
}));
test('only current, time-bounded official geometry is accepted; no demo/past/live mixing',()=>{
  assert.equal(validateControl(control,now).zone.approximate,false);
  for(const patch of [{synthetic:true},{synthetic:undefined},{historical:true},{historical:undefined},{sourceUrl:'https://evil.example/'},{sourceUrl:'https://www.geoje.go.kr/?key=secret'},{sourceUrl:'http://www.geoje.go.kr/'},{availableAt:iso(1000)},{validUntil:iso(-1)},{zone:{...control.zone,footprint:{type:'Point',coordinates:[128.62,34.88]}}}])assert.throws(()=>validateControl({...control,...patch},now));
});
test('official control store publish, withdrawal and expiry use real geometry',async()=>withStore(async(store,_path,setClock)=>{
  await store.saveControl(control);assert.equal((await store.publicSnapshot()).hazards[0].footprint?.type,'LineString');
  await store.withdrawControl(control.id);assert.equal((await store.publicSnapshot()).hazards.length,0);
  await store.saveControl(control);setClock(now+60000);assert.equal((await store.publicSnapshot()).hazards.length,0);
}));
test('pending -> reviewed report -> detour -> withdrawal integration is conservative',async()=>withStore(async(store)=>{
  const direct:RouteCandidate={id:'direct',distanceKm:1,durationMinutes:2,path:[{lat:34.88,lng:128.618},{lat:34.88,lng:128.622}],roadNames:['합성 직행'],guides:[],hazardIds:[],reasons:[],status:'candidate'};
  const detour={...direct,id:'detour',durationMinutes:4,path:[{lat:34.885,lng:128.618},{lat:34.885,lng:128.622}]};
  const options={trafficOk:true,trafficAt:iso(),severeRain:false,now};
  const item=await store.submit(report);assert.equal(selectRoute([direct,detour],(await store.publicSnapshot()).hazards,options).selectedId,'direct');
  await store.review(item.id,review);const result=selectRoute([direct,detour],(await store.publicSnapshot()).hazards,options);assert.equal(result.selectedId,'detour');assert.equal(result.candidates[0].status,'blocked');
  assert.equal(selectRoute([direct],(await store.publicSnapshot()).hazards,options).status,'blocked');
  await store.review(item.id,{...review,state:'withdrawn'});assert.equal(selectRoute([direct,detour],(await store.publicSnapshot()).hazards,options).selectedId,'direct');
}));
test('community snapshot freshness does not turn delayed/missing reports into a current empty list',()=>{
  const data={revision:0,fetchedAt:iso(),hazards:[],facilities:[]};assert.equal(communityIsFresh(data,now),true);
  assert.equal(communityIsFresh(data,now+180001),false);assert.equal(communityIsFresh({...data,fetchedAt:iso(5001)},now),false);assert.equal(communityIsFresh(null,now),false);
});
test('delivery-time clock skew within 5 seconds is tolerated without admitting future observations',()=>{
  assert.equal(communityIsFresh({revision:0,fetchedAt:iso(500),hazards:[],facilities:[]},now),true);
  assert.throws(()=>validateReport({...report,observedAt:iso(500)},now));
  assert.throws(()=>validateFacilityCheck({...facility,checkedAt:iso(500)},now));
});
test('server-side facility gate does not publish a route to a closed/full/inaccessible or changed entrance',()=>{
  const candidate:RouteCandidate={id:'test',distanceKm:1,durationMinutes:2,path:[{lat:34.88,lng:128.618},{lat:34.88,lng:128.622}],roadNames:[],guides:[],hazardIds:[],reasons:[],status:'candidate'};
  const route=selectRoute([candidate],[],{trafficOk:true,trafficAt:iso(),now,severeRain:false});
  for(const patch of [{operation:'closed',remainingPlaces:null},{remainingPlaces:0},{access:'blocked'},{entrance:{lat:34.89,lng:128.63}}]){
    const check=validateFacilityCheck({...facility,...patch},now);const result=applyFacilityRouteGate(route,check,shelter,now);assert.equal(result.status,'unverified');assert.deepEqual(result.path,[]);
  }
  const unknown=applyFacilityRouteGate(route,undefined,shelter,now);assert.equal(unknown.status,'candidate');assert.equal(unknown.safetyChecks?.at(-1)?.status,'unknown');
});
