import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {reconcileShelterAccessibility,explicitRoadAddress,type AccessibilitySourceRow,type AccessibilityTarget} from '../src/validation/shelterAccessibilityJoin';
import {linkedShelterAccessibility,accessibilityTargetIdentity,type AccessibilityLink} from '../src/server/shelterAccessibility';
import {INCHEON_ACCESSIBILITY_URL,isDatedShelterAccessibility,type DatedShelterAccessibility} from '../src/domain/shelterAccessibility';
import {ShelterAccessibilityReference} from '../src/components/ShelterAccessibilityReference';
import {facilitySummary,NationalService} from '../src/server/nationalService';
import {queryRegions} from '../src/domain/nationalRegions';
import {parseNationalResult} from '../src/domain/nationalResult';
import {OfficialAlerts} from '../src/server/officialAlerts';
import registry from '../src/data/incheonShelterAccessibility.json';

const fixtureRow:AccessibilitySourceRow={sourceRow:5,sourceSequence:'1',district:'미추홀구',name:'합성 시험시설',detailBuilding:'합성 강당',address:'인천광역시 미추홀구 합성시험로 10',seismicDesign:'미적용',entranceAccessibility:'경사로 없음, 승강기 없음',accessibleToilet:'무(2층에 유)',otherAmenities:'',note:''};
const fixtureTarget:AccessibilityTarget={id:'2817700000:test',name:fixtureRow.name,address:fixtureRow.address,province:'인천광역시',district:'미추홀구',regionCode:'2817700000',roadAddress:fixtureRow.address};
const decision=(source=fixtureRow,target=fixtureTarget)=>reconcileShelterAccessibility([source],[target])[0];
const sourceRows=JSON.parse(readFileSync(resolve('../../../output/incheon-accessibility-join-20261025/source-rows.json'),'utf8')) as AccessibilitySourceRow[];
const snapshot=JSON.parse(readFileSync('data/shelters-national.json','utf8'));
const liveDecisions=reconcileShelterAccessibility(sourceRows,snapshot.items);
const first=registry.links[0] as AccessibilityLink;
const actual=snapshot.items.find((i:any)=>i.id===first.facilityId);
const province=queryRegions.find(r=>r.province==='인천광역시'&&!r.district)!;

test('accessibility exact full-name and full-address match accepts only one identity',()=>{
 assert.equal(decision().status,'matched');assert.equal(decision().targetId,fixtureTarget.id);
 assert.equal(decision({...fixtureRow,name:'합성   시험시설',address:'인천 미추홀구 합성시험로 10'}).status,'matched');
});
test('same name without an explicit road address is held, never name-only matched',()=>{
 assert.equal(decision(fixtureRow,{...fixtureTarget,address:'합성 시험시설',roadAddress:''}).status,'held');
});
test('concatenated house and lot numbers cannot be guessed or truncated',()=>{
 assert.equal(decision(fixtureRow,{...fixtureTarget,address:'인천광역시 미추홀구 합성시험로 1020-1',roadAddress:''}).status,'held');
 assert.notEqual(explicitRoadAddress('인천광역시 미추홀구 합성시험로 1020-1'),explicitRoadAddress(fixtureRow.address));
 assert.equal(explicitRoadAddress('인천광역시 미추홀구 합성시험로 10 20-1'),null);
});
test('an explicit legal-locality parenthesis is a boundary, not inferred geocoding',()=>{
 assert.equal(decision(fixtureRow,{...fixtureTarget,address:'시설명',roadAddress:'시설명',lotAddress:'인천광역시 미추홀구 합성시험로 10(시험동)20-1'}).status,'matched');
 assert.equal(explicitRoadAddress('인천광역시 미추홀구 합성시험동 20-1'),null);
});
test('building and floor qualifiers are not stripped to manufacture identity',()=>{
 assert.equal(explicitRoadAddress('인천광역시 미추홀구 합성시험로 10(학교 강당)'),null);
 assert.equal(explicitRoadAddress('인천광역시 미추홀구 합성시험로 10 2층'),null);
 assert.equal(decision(fixtureRow,{...fixtureTarget,name:'합성 시험시설 별관'}).status,'held');
});
test('explicit locality conflicts are held instead of silently deleting qualifiers',()=>{
 assert.equal(decision({...fixtureRow,address:fixtureRow.address+'(갑동)'},{...fixtureTarget,address:fixtureTarget.address+'(을동)',roadAddress:''}).reason,'explicit_locality_conflict');
 assert.equal(decision(fixtureRow,{...fixtureTarget,roadAddress:fixtureTarget.address+'(갑동)',lotAddress:fixtureTarget.address+'(을동)'}).reason,'explicit_locality_conflict');
});
test('same address and different facility name remain held',()=>assert.equal(decision(fixtureRow,{...fixtureTarget,name:'다른 합성 시설'}).status,'held'));
test('multiple national candidates never select the first record',()=>{
 const targets=[fixtureTarget,{...fixtureTarget,id:'other'}];
 assert.equal(reconcileShelterAccessibility([fixtureRow],targets)[0].reason,'multiple_target_records');
 assert.equal(reconcileShelterAccessibility([fixtureRow],targets.reverse())[0].status,'held');
});
test('multiple source buildings for one national record are held in both orders',()=>{
 const rows=[fixtureRow,{...fixtureRow,sourceRow:6,sourceSequence:'2',detailBuilding:'다른 강당'}];
 for(const r of [rows,[...rows].reverse()])assert(reconcileShelterAccessibility(r,[fixtureTarget]).every(d=>d.status==='held'&&d.reason==='multiple_source_buildings_or_rows'));
});
test('duplicate source row or target ID is rejected rather than deduplicated',()=>{
 assert.throws(()=>reconcileShelterAccessibility([fixtureRow,fixtureRow],[fixtureTarget]),/DUPLICATE_SOURCE/);
 assert.throws(()=>reconcileShelterAccessibility([fixtureRow],[fixtureTarget,fixtureTarget]),/DUPLICATE_TARGET/);
});
test('conflicting target road addresses remain held even if one matches',()=>{
 assert.equal(decision(fixtureRow,{...fixtureTarget,lotAddress:'인천광역시 미추홀구 다른시험로 20'}).reason,'conflicting_target_road_addresses');
});
test('cross-province code conflict is held despite identical name/address',()=>{
 assert.equal(decision(fixtureRow,{...fixtureTarget,regionCode:'1111000000'}).reason,'target_region_conflict_or_unresolved');
});
test('missing source building or inconsistent source district never auto-joins',()=>{
 assert.equal(decision({...fixtureRow,detailBuilding:''}).status,'held');
 assert.equal(decision({...fixtureRow,district:'연수구'}).status,'held');
});
test('all 613 original rows reconcile into 294 unique links and 319 held rows',()=>{
 assert.equal(sourceRows.length,613);assert.equal(liveDecisions.length,613);
 const matched=liveDecisions.filter(d=>d.status==='matched');assert.equal(matched.length,294);assert.equal(new Set(matched.map(d=>d.targetId)).size,294);
 assert.equal(liveDecisions.filter(d=>d.status==='held').length,319);
 assert.deepEqual(new Set(registry.links.map(l=>l.facilityId)),new Set(matched.map(d=>d.targetId)));
});
test('references preserve literal source qualifiers and dated provenance',()=>{
 for(const link of registry.links){const r=sourceRows.find(s=>s.sourceRow===link.reference.sourceRow)!;
  assert.equal(link.reference.detailBuilding,r.detailBuilding);assert.equal(link.reference.entranceAccessibility,r.entranceAccessibility);assert.equal(link.reference.accessibleToilet,r.accessibleToilet);
  assert(isDatedShelterAccessibility(link.reference));assert.equal(link.reference.referenceMonth,'2025-03');
 }
});
test('target mutations, renamed buildings and duplicate links cannot retain a stale attachment',()=>{
 assert(linkedShelterAccessibility(actual));assert.equal(linkedShelterAccessibility({...actual,name:actual.name+'별관'}),undefined);
 assert.equal(linkedShelterAccessibility({...actual,address:actual.address+' 수정'}),undefined);
 assert.equal(linkedShelterAccessibility({...actual,regionCode:'1111000000'}),undefined);
 assert.equal(linkedShelterAccessibility(actual,[first,first]),undefined);
});
test('invalid historical metadata or live-status claims are rejected',()=>{
 for(const bad of [{...first.reference,referenceMonth:'2026-10'},{...first.reference,currentOpening:'open'},{...first.reference,vacancy:100},{...first.reference,wheelchairAccessible:true},{...first.reference,sourceUrl:'javascript:alert(1)'}]){
  assert(!isDatedShelterAccessibility(bad));assert.equal(linkedShelterAccessibility(actual,[{...first,reference:bad as DatedShelterAccessibility}]),undefined);
 }
 assert.equal(first.targetIdentity,accessibilityTargetIdentity(actual));
});
test('held facilities receive no historical metadata by name or proximity fallback',()=>{
 const heldIds=new Set(liveDecisions.filter(d=>d.status==='held').flatMap(d=>d.candidateIds));
 for(const id of heldIds){const item=snapshot.items.find((i:any)=>i.id===id);assert.equal(linkedShelterAccessibility(item),undefined);}
 assert.equal(linkedShelterAccessibility({...actual,id:'unmatched-id'}),undefined);
});
test('all linked references keep current opening, vacancy and walking/entrance geometry unknown',()=>{
 for(const l of registry.links){const v=linkedShelterAccessibility(snapshot.items.find((t:any)=>t.id===l.facilityId))!;
  assert.equal(v.currentOpening,'unknown');assert.equal(v.vacancy,'unknown');assert.equal(v.entranceLocation,'unverified');assert.equal(v.walkingAccess,'unverified');
  for(const k of ['lat','lng','entrance','remainingPlaces','wheelchairAccessible','operationalEvidence','score'])assert(!(k in v));
 }
});
test('national facility summary adds reference only, preserving original capacity/time/status',()=>{
 const before=JSON.stringify(snapshot),one={...snapshot,totalCount:1,invalidCount:0,items:[actual]};
 const result=facilitySummary(province,one,Date.parse(snapshot.fetchedAt)+86400001);
 assert.equal(result.state,'stale');assert.equal(result.fetchedAt,snapshot.fetchedAt);assert.equal(result.items[0].capacity,actual.capacity);
 assert(result.items[0].accessibilityReference);assert.match(result.message,/現在|현재 개방/);assert.equal(JSON.stringify(snapshot),before);
});
test('historical reference displays age, literal constraints and unknown opening/vacancy',()=>{
 const html=renderToStaticMarkup(React.createElement(ShelterAccessibilityReference,{reference:{...first.reference,entranceAccessibility:fixtureRow.entranceAccessibility,accessibleToilet:fixtureRow.accessibleToilet}}));
 for(const label of ['2025년 3월 기준','경사로 없음, 승강기 없음','무(2층에 유)','현재 개방','빈자리','출입구 위치'])assert(html.includes(label));
 assert(html.includes(INCHEON_ACCESSIBILITY_URL));assert(!html.includes('운영중'));
 assert.match(renderToStaticMarkup(React.createElement(ShelterAccessibilityReference,{})),/미연계.*미확인/);
});
test('national result parser rejects tampered accessibility metadata',async()=>{
 const s=new NationalService({facilities:async()=>({...snapshot,totalCount:1,invalidCount:0,items:[actual]}),alerts:new OfficialAlerts({key:()=>undefined}),clock:()=>Date.parse(snapshot.fetchedAt)});
 const result=await s.read(province.code);assert.doesNotThrow(()=>parseNationalResult(result,province.code));
 for(const bad of [{...first.reference,currentOpening:'open'},{...first.reference,referenceMonth:'2026-10'},{...first.reference,sourceUrl:'https://example.invalid'}]){
  const v=structuredClone(result);v.shelters.items[0].accessibilityReference=bad as DatedShelterAccessibility;assert.throws(()=>parseNationalResult(v,province.code),/INVALID/);
 }
});
test('new accessibility linkage makes no provider requests and keeps registry byte-for-byte unchanged',async()=>{
 let providerCalls=0;const before=readFileSync('data/shelters-national.json');
 const service=new NationalService({facilities:async()=>snapshot,alerts:new OfficialAlerts({key:()=>undefined,fetcher:async()=>{providerCalls++;throw Error('FORBIDDEN_PROVIDER_CALL');}}),clock:()=>Date.parse(snapshot.fetchedAt)});
 await service.read(province.code);assert.equal(providerCalls,0);assert.deepEqual(readFileSync('data/shelters-national.json'),before);
});
