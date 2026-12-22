import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearestFacilities,citizenRiskHeadline,routeMapPresentation} from '../src/domain/citizenPresentation';
import {scenarioData,scenarioRoute} from '../src/domain/demo';
import {rankShelters} from '../src/domain/shelter';

test('nearest display order uses current query coordinates without changing eligibility or risk rank',()=>{
 const data=scenarioData('침수위험');const items=rankShelters(data.shelters,data.riskZones);
 const snapshot=JSON.stringify(items);const origin=items.at(-1)!.shelter;
 const rows=nearestFacilities(items,origin);assert.equal(rows[0].item.shelter.id,origin.id);assert.equal(rows[0].distanceKm,0);
 assert.equal(JSON.stringify(items),snapshot);assert(rows.every(r=>items.includes(r.item)));
 const held={...items[0],eligible:false};assert.equal(nearestFacilities([held],held.shelter)[0].item.eligible,false);
});
test('unknown or invalid coordinates stay unknown, not zero or stale stored distances',()=>{
 const data=scenarioData('침수위험'),item=rankShelters(data.shelters,data.riskZones)[0];
 assert.equal(nearestFacilities([item],{lat:NaN,lng:128})[0].distanceKm,null);
 const invalid={...item,shelter:{...item.shelter,lat:0,distance:0}};
 assert.equal(nearestFacilities([invalid,item],data.userLocation)[1].distanceKm,null);
});
test('tie-breaking is deterministic without dropping duplicate-name facilities',()=>{
 const data=scenarioData('침수위험'),item=rankShelters(data.shelters,data.riskZones)[0];
 const a={...item,shelter:{...item.shelter,id:'a'}},b={...item,shelter:{...item.shelter,id:'b'}};
 assert.deepEqual(nearestFacilities([b,a],data.userLocation).map(r=>r.item.shelter.id),['a','b']);
});
test('flood wording emphasizes danger without promoting unknown or low levels',()=>{
 assert.equal(citizenRiskHeadline('위험'),'침수 위험!');assert.equal(citizenRiskHeadline('경계'),'침수 경계!');
 assert.equal(citizenRiskHeadline('낮음'),'낮음');assert.equal(citizenRiskHeadline('판단 보류'),'판단 보류');assert.equal(citizenRiskHeadline('주의'),'주의');
});
test('synthetic route is visibly conceptual, real geometry keeps its source and is never smoothed',()=>{
 const data=scenarioData('침수위험'),route=scenarioRoute(data,data.shelters[0]),before=JSON.stringify(route.path);
 const demo=routeMapPresentation(route,false);assert(demo.drawable);assert.equal(demo.strokeStyle,'dash');assert.match(demo.detail,/가상 좌표/);
 const real=routeMapPresentation({...route,demo:false},false);assert(real.drawable);assert.equal(real.strokeStyle,'solid');assert.match(real.detail,/좌표를 그대로/);assert.equal(JSON.stringify(route.path),before);
});
test('stale, blocked or malformed routes never produce a current route line',()=>{
 const data=scenarioData('침수위험'),route=scenarioRoute(data,data.shelters[0]);
 assert.equal(routeMapPresentation(route,true).drawable,false);assert.equal(routeMapPresentation({...route,status:'blocked'},false).drawable,false);
 assert.equal(routeMapPresentation({...route,path:[{lat:0,lng:0},{lat:35,lng:128}]},false).drawable,false);
 assert.equal(routeMapPresentation(null,false).drawable,false);
 assert.equal(routeMapPresentation({...route,status:'blocked'},false).title,'경로선 미확인');
 assert.match(routeMapPresentation(route,true).title,/재검사 필요/);
});
