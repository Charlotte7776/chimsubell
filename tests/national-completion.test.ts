import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {NationalFacilityCard,RegisteredFacilityMap} from '../src/components/NationalFacilityCard';
import {explicitParcelAddress,reconcileShelterAccessibility,type AccessibilitySourceRow} from '../src/validation/shelterAccessibilityJoin';
import {parseNationalResult} from '../src/domain/nationalResult';
import {NationalService} from '../src/server/nationalService';import {queryRegions} from '../src/domain/nationalRegions';import {OfficialAlerts} from '../src/server/officialAlerts';
import {reviewPlannedPath} from '../src/validation/publicAccessEvidence';
import registry from '../src/data/incheonShelterAccessibility.json';
const snapshot=JSON.parse(fs.readFileSync('data/shelters-national.json','utf8'));
const previous=JSON.parse(fs.readFileSync('../../../output/incheon-accessibility-join-20261025/join-review.json','utf8'));
const rows=JSON.parse(fs.readFileSync('../../../output/incheon-accessibility-join-20261025/source-rows.json','utf8')) as AccessibilitySourceRow[];
const region=queryRegions.find(r=>r.province==='인천광역시'&&!r.district)!;
const actual=snapshot.items.find((i:any)=>i.id===registry.links[0].facilityId);
test('two extra parcel-address matches preserve literal original addresses and one-to-one identity',()=>{
 const prior=new Set(previous.decisions.filter((d:any)=>d.status==='matched').map((d:any)=>d.targetId));
 const results=reconcileShelterAccessibility(rows,snapshot.items),newMatches=results.filter(d=>d.status==='matched'&&!prior.has(d.targetId));
 assert.equal(newMatches.length,2);assert.deepEqual(newMatches.map(d=>d.sourceRow).sort((a,b)=>a-b),[281,399]);
 for(const d of newMatches){const source=rows.find(r=>r.sourceRow===d.sourceRow)!,target=snapshot.items.find((t:any)=>t.id===d.targetId);assert(explicitParcelAddress(source.address));assert.equal(d.reason,'unique_exact_name_and_full_original_address');assert([target.address,target.roadAddress,target.lotAddress].some((s:string)=>typeof s==='string'&&s.replace(/\s/g,'')===source.address.replace(/\s/g,'')));}
 assert.equal(results.filter(d=>d.status==='matched').length,294);assert.equal(results.filter(d=>d.status==='held').length,319);
 for(const id of prior)assert(results.some(d=>d.targetId===id&&d.status==='matched'));
});
test('parcel addresses are not inferred from a road address, neighboring number or vague floor text',()=>{
 assert(explicitParcelAddress('인천광역시 연수구 청학동 169-1'));
 for(const value of ['인천광역시 연수구 청학로 169-1','인천광역시 연수구 시설명 2층','청학동 169-1'])assert.equal(explicitParcelAddress(value),null);
 const source=rows.find(r=>r.sourceRow===281)!,target=snapshot.items.find((t:any)=>t.id==='2818500000:384');
 assert.equal(reconcileShelterAccessibility([{...source,address:source.address.replace('169-1','169-10')}],[target])[0].status,'held');
});
test('facility card keeps map opt-in and labels archived attributes and uncertain access',()=>{
 const html=renderToStaticMarkup(React.createElement(NationalFacilityCard,{item:{...actual,accessibilityReference:registry.links[0].reference as any},fetchedAt:snapshot.fetchedAt}));
 for(const text of ['현재 개방 미확인','실시간 빈자리 미확인','과거 등록위치 지도 보기','2025년 3월 기준','실제 대피용 출입구 좌표','마지막 보행 접근선'])assert(html.includes(text));
 assert(!html.includes('registered-map-canvas'));assert(!html.includes('sdk.js'));assert(!html.includes('운영중'));
});
test('map component never supplies a fabricated route or entrance label',()=>{
 const html=renderToStaticMarkup(React.createElement(RegisteredFacilityMap,{item:actual}));
 assert(html.includes('과거 등록 위치'));assert(html.includes('실제 출입구'));assert(!html.includes('polyline'));assert(!html.includes('안전한 경로'));
});
test('reference coordinates are validated before storing a national UI response',async()=>{
 const service=new NationalService({facilities:async()=>({...snapshot,totalCount:1,invalidCount:0,items:[actual]}),alerts:new OfficialAlerts({key:()=>undefined}),clock:()=>Date.parse(snapshot.fetchedAt)});
 const result=await service.read(region.code);assert.equal(result.shelters.items[0].lat,actual.lat);assert.equal(result.shelters.items[0].lng,actual.lng);
 assert.doesNotThrow(()=>parseNationalResult(result,region.code));
 for(const point of [{lat:0,lng:0},{lat:NaN,lng:127},{lat:37,lng:undefined},{lat:37,lng:133}]){const changed=structuredClone(result);Object.assign(changed.shelters.items[0],point);assert.throws(()=>parseNationalResult(changed,region.code),/INVALID/);}
});
test('senior form controls and reference details have large bounded tap targets',()=>{
 const css=fs.readFileSync('src/components/nationalDataStatus.css','utf8');assert(css.includes('.national-query-picker select'));assert(css.includes('min-height:56px;font-size:20px'));assert(css.includes('.senior-view .national-facility-card'));
});
test('planned access coincidence does not become an actual road/entrance connection',()=>{
 const reviewed=reviewPlannedPath({id:'synthetic',parts:[[[0,0],[10,0]]],crsDeclared:true,embeddedPrj:true},[{id:'synthetic',point:[10,0]}]);
 assert.equal(reviewed.endpointCandidates[1].candidates[0].distanceM,0);assert.equal(reviewed.navigationAuthorized,false);assert.equal(reviewed.directionVerified,false);assert.equal(reviewed.entranceVerified,false);assert.equal(reviewed.currentAccessVerified,false);
});
