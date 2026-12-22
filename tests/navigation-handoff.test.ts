import {test} from 'node:test';
import assert from 'node:assert/strict';
import {navigationHandoff,kakaoMapDestinationUrl,kakaoNaviDestination,walkHandoff,kakaoMapWalkUrl} from '../src/domain/navigationHandoff';
import {selectRoute} from '../src/domain/routing';
import type {LiveRoute,Shelter,RouteCandidate} from '../src/types';
import type {FacilityCheck} from '../src/domain/operations';

const now=Date.parse('2026-10-31T10:00:00Z'),iso=(offset=0)=>new Date(now+offset).toISOString();
const shelter:Shelter={id:'test-only',name:'시험 시설 / A & B',lat:34.88,lng:128.62,distance:1,estimatedTimeDrive:0,estimatedTimeWalk:0,capacity:100,capacityAvailable:false,isHigherGround:false,wheelchairAccessible:false,status:'운영정보 미제공',phone:''};
const candidate:RouteCandidate={id:'c1',distanceKm:1,durationMinutes:3,path:[{lat:34.881,lng:128.621},{lat:34.88,lng:128.62}],roadNames:[],guides:[],hazardIds:[],reasons:[],status:'candidate'};
const fixture=():LiveRoute=>({...selectRoute([candidate],[],{trafficOk:true,trafficAt:iso(),severeRain:false,now}),destination:{lat:shelter.lat,lng:shelter.lng},demo:false});
const gate=(route:LiveRoute|null=fixture(),facility:Shelter|undefined=shelter,expired=false,synthetic=false,time=now)=>navigationHandoff(route,facility,expired,synthetic,time);

test('fresh checked destination can be handed off without upgrading unknown facility operation',()=>{
 const result=gate();assert.equal(result.allowed,true);assert.deepEqual(result.destination,{name:shelter.name,lat:shelter.lat,lng:shelter.lng});
 assert.equal(shelter.status,'운영정보 미제공');assert.equal(shelter.operationalEvidence,undefined);
});
test('demo/training route cannot leave the app even if route and clock look valid',()=>{
 assert.equal(gate({...fixture(),demo:true}).allowed,false);assert.equal(gate(fixture(),shelter,false,true).allowed,false);
});
test('missing, stale, rejected, and explicitly expired routes cannot leave',()=>{
 assert.equal(gate(null).allowed,false);assert.equal(navigationHandoff(fixture(),undefined,false,false,now).allowed,false);
 assert.equal(gate(fixture(),shelter,true).allowed,false);
 for(const status of ['blocked','unverified','unavailable'] as const)assert.equal(gate({...fixture(),status}).allowed,false);
 for(const patch of [{checkedAt:'bad'},{expiresAt:'bad'},{checkedAt:iso(1)},{checkedAt:iso(-300001)},{expiresAt:iso()}])assert.equal(gate({...fixture(),...patch}).allowed,false);
 assert.equal(gate(fixture(),shelter,false,false,now+300001).allowed,false);
});
test('selected route must have a usable candidate and real coordinate sequence',()=>{
 for(const patch of [{selectedId:undefined},{selectedId:'other'},{candidates:[]},{candidates:[{...candidate,status:'blocked' as const}]},{path:[]},{path:[candidate.path[0]]},{path:[{lat:NaN,lng:128.62},candidate.path[1]]}])assert.equal(gate({...fixture(),...patch}).allowed,false);
});
test('destination mismatch, malformed point, or missing name requires recheck',()=>{
 for(const patch of [{destination:undefined},{destination:{lat:0,lng:0}},{destination:{lat:34.89,lng:128.62}}])assert.equal(gate({...fixture(),...patch}).allowed,false);
 assert.equal(gate(fixture(),{...shelter,name:' '}).allowed,false);
 assert.equal(gate(fixture(),{...shelter,lat:NaN}).allowed,false);
});
const evidence:FacilityCheck={shelterId:shelter.id,operation:'open',remainingPlaces:3,access:'accessible',checkedAt:iso(),expiresAt:iso(60000),source:'단위시험 전용'};
test('a new closed, full, or blocked facility check stops handoff',()=>{
 for(const patch of [{operation:'closed' as const},{remainingPlaces:0},{access:'blocked' as const}])assert.equal(gate(fixture(),{...shelter,operationalEvidence:{...evidence,...patch}}).allowed,false);
});
test('new/expired entrance evidence cannot silently retarget a checked route',()=>{
 const entrance={lat:34.882,lng:128.623},facility={...shelter,operationalEvidence:{...evidence,entrance}};
 assert.equal(gate(fixture(),facility).allowed,false);
 const checked={...fixture(),destination:entrance};assert.equal(gate(checked,facility).allowed,true);
 assert.equal(gate(checked,facility,false,false,now+60001).allowed,false);
});
test('official map URL safely encodes the name; SDK x/y are longitude/latitude',()=>{
 const destination={name:shelter.name,lat:34.88,lng:128.62};
 assert.equal(kakaoMapDestinationUrl(destination),'https://map.kakao.com/link/to/'+encodeURIComponent(destination.name)+',34.88,128.62');
 assert.deepEqual(kakaoNaviDestination(destination),{name:destination.name,x:128.62,y:34.88,coordType:'wgs84'});
 assert.deepEqual(Object.keys(kakaoNaviDestination(destination)).sort(),['coordType','name','x','y']);
 for(const bad of [{...destination,name:''},{...destination,lat:NaN},{...destination,lng:0}]){assert.throws(()=>kakaoMapDestinationUrl(bad));assert.throws(()=>kakaoNaviDestination(bad));}
});
test('walking handoff needs only a real facility and sends destination-only FOOT link without our position',()=>{
 assert.equal(walkHandoff(undefined,false,now).allowed,false);
 assert.equal(walkHandoff(shelter,true,now).allowed,false);
 assert.equal(walkHandoff({...shelter,name:' '},false,now).allowed,false);
 const ok=walkHandoff(shelter,false,now);
 assert.equal(ok.allowed,true);assert.deepEqual(ok.destination,{name:shelter.name,lat:34.88,lng:128.62});
 const url=kakaoMapWalkUrl(ok.destination!);
 assert.equal(url,'kakaomap://route?ep=34.88,128.62&by=foot');assert.doesNotMatch(url,/sp=/);
 assert.throws(()=>kakaoMapWalkUrl({name:'',lat:34.88,lng:128.62}));
});
