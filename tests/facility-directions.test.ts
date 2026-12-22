import {test} from 'node:test';
import assert from 'node:assert/strict';
import {facilityDirections} from '../src/domain/facilityDirections';
import {kakaoMapWalkUrl,kakaoNaviDestination} from '../src/domain/navigationHandoff';
import type {Shelter} from '../src/types';
const facility={id:'fixture',name:'공개 시험 시설',lat:35.82,lng:127.14,status:'운영정보 미제공'} as Shelter;
test('destination-only handoff carries selected facility and correct foot/WGS84 axes without GPS',()=>{
 const gate=facilityDirections(facility,false);assert.ok(gate.allowed);if(!gate.allowed)return;
 assert.equal(kakaoMapWalkUrl(gate.destination),'kakaomap://route?ep=35.82,127.14&by=foot');
 assert.deepEqual(kakaoNaviDestination(gate.destination),{name:facility.name,x:127.14,y:35.82,coordType:'wgs84'});
});
test('demo mode still launches the destination-only handoff (11-25 user request)',()=>{
 const gate=facilityDirections(facility,true);assert.ok(gate.allowed);if(!gate.allowed)return;
 assert.deepEqual(gate.destination,{name:facility.name,lat:35.82,lng:127.14});
 assert.equal(facilityDirections({...facility,status:'폐쇄'},true).allowed,false);
 assert.equal(facilityDirections({...facility,id:'training-primary'},true).allowed,false);
});
test('excluded, closed, invalid coordinates and current operational blocks cannot launch',()=>{
 assert.equal(facilityDirections(facility,false,false).allowed,false);
 assert.equal(facilityDirections({...facility,status:'폐쇄'},false).allowed,false);assert.equal(facilityDirections({...facility,lat:NaN},false).allowed,false);
 for(const change of [{operation:'closed'},{access:'blocked'},{remainingPlaces:0}]){
  const check={shelterId:facility.id,operation:'unknown',access:'unknown',remainingPlaces:null,checkedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),source:'합성 시험 근거',...change};
  assert.equal(facilityDirections({...facility,operationalEvidence:check as any},false).allowed,false);
 }
});
test('only the matching facility live entrance replaces the registered destination',()=>{
 const check={shelterId:facility.id,operation:'unknown',access:'unknown',remainingPlaces:null,checkedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),source:'합성 시험 근거',entrance:{lat:35.821,lng:127.141}} as const;
 assert.equal(facilityDirections({...facility,operationalEvidence:check},false).destination?.lat,35.821);
 assert.equal(facilityDirections({...facility,operationalEvidence:{...check,shelterId:'another'}},false).destination?.lat,35.82);
});
