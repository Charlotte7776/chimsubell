import {test} from 'node:test';import assert from 'node:assert/strict';
import {parseDesignationTable,reviewDesignationTable,compareFacilityDesignation,roadAddressKey} from '../src/validation/facilityDesignation';
const row=(cols:Record<number,string>)=>Object.entries(cols).map(([colAddr,text])=>({text,address:{colAddr}}));
const table=()=>({rows:[row({0:'연번',1:'면동',2:'시설명',3:'인원',4:'주소'}),row({0:'합계',1:'2개소'}),row({0:'1',1:'고현동',2:'시험시설A',3:'100',4:'경상남도 거제시 계룡로 125(고현동)'}),row({0:'2',2:'시험시설B',3:'1,200',4:'거제시 계룡로 126'})]});
test('designation: merged area cells are inherited but no operations or vacancy is fabricated',()=>{
  const values=parseDesignationTable(table(),1,2);assert.equal(values[1].area,'고현동');assert.equal(values[1].registeredCapacity,1200);assert.ok(values.every(v=>v.operation==='unknown'&&v.remainingPlaces===null&&!v.entranceVerified&&v.access==='unknown'));
});
test('designation: source count, sequence and capacity errors are rejected',()=>{
  assert.throws(()=>parseDesignationTable(table(),1,3));const missing=table();missing.rows[2]=row({0:'1',2:'시험시설A',3:'100',4:'계룡로 125'});assert.throws(()=>parseDesignationTable(missing,1,2));
  const duplicate=table();duplicate.rows[3][0].text='1';assert.throws(()=>parseDesignationTable(duplicate,1,2));const negative=table();negative.rows[2][3].text='-1';assert.throws(()=>parseDesignationTable(negative,1,2));
});
test('designation: name alone cannot confirm identity at a different address',()=>{
  const rows=parseDesignationTable(table(),2,2),match=compareFacilityDesignation({name:'시험시설A',address:'거제시 계룡로 999',capacity:100},rows);assert.equal(match[0].sameNameAndRoadAddress,false);assert.equal(match[0].operationalEvidenceEligible,false);
});
test('designation: dated capacity comparison never becomes current available places',()=>{
  const rows=parseDesignationTable(table(),3,2),match=compareFacilityDesignation({name:'시험시설A',address:'거제시 계룡로125(고현동)123',capacity:77},rows);assert.equal(match[0].sameNameAndRoadAddress,true);assert.equal(match[0].capacityChanged,true);assert.equal(match[0].remainingPlaces,null);assert.equal(match[0].entranceVerified,false);
  assert.equal(roadAddressKey('주소 미제공'),null);
});
test('designation: merged name/capacity rows are quarantined, never cloned as another facility',()=>{
  const source=table();source.rows[3]=row({0:'2'});const result=reviewDesignationTable(source,1,2);assert.equal(result.numberedRows,2);assert.equal(result.records.length,1);assert.equal(result.quarantined[0].sequence,2);assert.throws(()=>parseDesignationTable(source,1,2));
});
