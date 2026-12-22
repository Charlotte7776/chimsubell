import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inspectRouteInventory,type UnderpassInventory,validInventory} from '../src/domain/routeInventory';
import {selectRoute} from '../src/domain/routing';
import type {RouteCandidate} from '../src/types';
const now=Date.parse('2026-10-15T12:00:00Z');
const direct:RouteCandidate={id:'direct',distanceKm:1,durationMinutes:2,path:[{lat:34.88,lng:128.618},{lat:34.88,lng:128.622}],roadNames:['합성 직행'],guides:[],hazardIds:[],reasons:[],status:'candidate'};
const detour={...direct,id:'detour',durationMinutes:4,path:[{lat:34.885,lng:128.618},{lat:34.885,lng:128.622}]};
const inventory:UnderpassInventory={version:1,region:'거제시',complete:false,sourceUrl:'https://www.data.go.kr/data/15081955/fileData.do',referenceDate:'2025-12-31',retrievedAt:new Date(now).toISOString(),sourceSha256:'0'.repeat(64),items:[{id:'test',name:'합성 지하차도',start:{lat:34.8799,lng:128.62},end:{lat:34.8801,lng:128.62},registeredLengthM:22,quality:'endpoint-approximation'}]};
const route=(candidates=[direct,detour])=>selectRoute(candidates,[],{trafficOk:true,trafficAt:new Date(now).toISOString(),severeRain:false,now});
test('official inventory has 8 Geoje underpasses and preserves the Jangpyeong length conflict',async()=>{
  const data=JSON.parse(await readFile('public/data/underpass-inventory.v1.json','utf8'));assert.equal(validInventory(data),true);assert.equal(data.items.length,8);assert.equal(data.items.find((i:any)=>i.name==='장평지하차도').quality,'length-conflict');assert.equal(data.complete,false);
});
test('inventory near-match is review evidence, not a present closure in ordinary conditions',()=>{
  const result=inspectRouteInventory(route(),inventory,false);assert.equal(result.selectedId,'direct');assert.equal(result.candidates[0].inventoryMatches?.length,1);assert.equal(result.safetyChecks?.find(c=>c.id==='underpass')?.status,'unknown');
});
test('strong-rain candidate close to official underpass yields to another inspected candidate',()=>{
  const result=inspectRouteInventory(route(),inventory,true);assert.equal(result.selectedId,'detour');assert.equal(result.candidates[0].status,'unverified');assert.equal(result.status,'candidate');
});
test('only approximate-underpass candidate under strong rain is withheld, not claimed as area-wide closure',()=>{
  const result=inspectRouteInventory(route([direct]),inventory,true);assert.equal(result.status,'unverified');assert.deepEqual(result.path,[]);assert.equal(result.selectedId,undefined);
});
test('length-conflict chord is not treated as a long exclusion line',()=>{
  const conflict={...inventory,items:[{...inventory.items[0],quality:'length-conflict' as const,start:{lat:34.87,lng:128.62},end:{lat:34.89,lng:128.62}}]};
  const result=inspectRouteInventory(route([direct]),conflict,true);assert.equal(result.status,'candidate');assert.equal(result.candidates[0].inventoryMatches?.length,0);
});
test('missing/malformed inventory cannot promote blocked or unknown routes',()=>{
  for(const value of [null,{...inventory,complete:true},{...inventory,items:[{}]}] as any[]){const withheld={...route(),status:'unverified' as const,path:[]};assert.equal(inspectRouteInventory(withheld,value,false).status,'unverified');}
});
