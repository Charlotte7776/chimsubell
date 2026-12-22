import {test} from 'node:test';import assert from 'node:assert/strict';
import fixtures from './fixtures/held-structures.json';
import {reviewStructureConflict} from '../src/server/structureConflictReview';
import {validatePublicStructure,type StructureKind} from '../src/server/publicStructureValidation';
const held=fixtures.filter(f=>validatePublicStructure(f.kind as StructureKind,f.raw,f.source).stagingStatus==='held');
test('all eight previously held source fixtures remain explicit review targets',()=>assert.equal(held.length,8));
for(const f of held)test('separate declared/address scopes without guessing: '+f.kind+' '+f.source.row,()=>{
 const original=JSON.stringify(f.raw),r=reviewStructureConflict(f.raw,f.source,'2026-10-22');
 assert.equal(JSON.stringify(f.raw),original);assert.equal(r.conflict,true);assert.equal(r.selectedOperationalRegion,null);
 assert.equal(r.currentOpening,'unknown');assert.equal(r.remainingCapacity,null);assert.equal(r.riskScoreUseAllowed,false);assert.equal(r.routeSafetyVerified,false);
});
test('management name alone cannot manufacture a location',()=>{
 const r=reviewStructureConflict({'관리기관명':'서울특별시 종로구청'},held[0].source,'2026-10-22');
 assert.equal(r.roadAddressRegionReference,null);assert.equal(r.lotAddressRegionReference,null);assert.equal(r.selectedOperationalRegion,null);
});
test('a coordinate in Korea is not point-in-administrative-boundary verification',()=>{
 const r=reviewStructureConflict({...held[0].raw,위도:'37.0',경도:'127.0'},held[0].source,'2026-10-22');assert.equal(r.coordinateBoundaryVerified,false);
});
