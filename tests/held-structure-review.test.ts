import {test} from 'node:test';import assert from 'node:assert/strict';
import fixtures from './fixtures/held-structures.json';
import reviews from '../src/data/structureRegionReviews.json';
import {validatePublicStructure,type StructureKind} from '../src/server/publicStructureValidation';
const check=(f:typeof fixtures[number],raw:any=f.raw,source=f.source,day='2026-10-22')=>validatePublicStructure(f.kind as StructureKind,raw,source,day);
for(const f of fixtures){
 const reviewed=reviews.entries.find(r=>r.sourceRow===f.source.row&&r.kind===f.kind);
 test('original source reconciliation fixture: '+f.kind+' row '+f.source.row,()=>{
  const before=JSON.stringify(f.raw),r=check(f);assert.equal(JSON.stringify(f.raw),before);assert.deepEqual(r.sourceFields,f.raw);
  assert.equal(r.stagingStatus,reviewed?'reference_only':'held');assert.equal(r.regionReview?.targetCode??null,reviewed?.targetCode??null);
  if(reviewed){assert.equal(r.regionResolution.officialCode,reviewed.targetCode);assert.equal(r.originalRegionResolution.status,'unresolved');}
  assert.equal(r.spatialBoundaryVerified,false);assert.equal(r.riskScoreUseAllowed,false);assert.equal(r.routeSafetyVerified,false);assert.equal(r.currentOpening,'unknown');assert.equal(r.remainingCapacity,null);
 });
}
for(const review of reviews.entries){
 const f=fixtures.find(f=>f.kind===review.kind&&f.source.row===review.sourceRow)!;
 test('review rejected for changed source hash '+review.id,()=>assert.equal(check(f,f.raw,{...f.source,sha256:'b'.repeat(64)}).regionReview,null));
 test('review rejected for another source row '+review.id,()=>assert.equal(check(f,f.raw,{...f.source,row:f.source.row+1}).regionReview,null));
 test('review rejected for changed input fields '+review.id,()=>assert.equal(check(f,{...f.raw,위도:'37.123456'}).regionReview,null));
 test('review rejected before review date '+review.id,()=>assert.equal(check(f,f.raw,f.source,'2026-10-21').regionReview,null));
}
test('a similarly misspelled synthetic address cannot inherit manual approval',()=>{const f=fixtures.find(f=>f.source.row===1195)!;assert.equal(check(f,{...f.raw,육교명:'합성 가짜 육교'}).stagingStatus,'held');});
