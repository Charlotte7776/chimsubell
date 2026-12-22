import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditUnderpassEvidence} from '../src/validation/roadEvidenceAudit';
const inventory=JSON.parse(await readFile('public/data/underpass-inventory.v1.json','utf8'));
const rows=inventory.items.map((item:any)=>({'터널명':item.name,'터널시작점위도':String(item.start.lat),'터널시작점경도':String(item.start.lng),'터널종료점위도':String(item.end.lat),'터널종료점경도':String(item.end.lng),'터널연장':String(item.registeredLengthM)}));
test('road evidence: all endpoint records remain unusable as official closure geometry',()=>{
  const result=auditUnderpassEvidence(inventory,rows);assert.equal(result.length,8);assert.ok(result.every(item=>item.sourceMatches&&!item.usableAsClosureGeometry));
  assert.deepEqual(result.filter(item=>item.lengthConflict).map(item=>item.name),['장평지하차도']);
});
test('road evidence: missing, duplicate or changed source rows require review rather than guessing fixes',()=>{
  for(const changed of [rows.slice(1),[...rows,rows[0]],[{...rows[0],'터널연장':'1'},...rows.slice(1)]]){
    const result=auditUnderpassEvidence(inventory,changed);assert.equal(result[0].sourceMatches,false);assert.equal(result[0].requiresReview,true);
  }
});
test('road evidence: invalid inventory fails closed and auditing never changes coordinates',()=>{
  assert.throws(()=>auditUnderpassEvidence({},rows));const before=JSON.stringify(inventory);auditUnderpassEvidence(inventory,rows);assert.equal(JSON.stringify(inventory),before);
});
