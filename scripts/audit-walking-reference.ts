import {readFile,writeFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {strictNumber,validDay} from '../src/server/publicStructureValidation';import {resolveFacilityRegion} from '../src/server/facilityRegionResolver';
const out='../../../output/mobility-readiness-20261022',doc=JSON.parse(await readFile(out+'/walking-roads-reference.json','utf8'));
const meta=JSON.parse(await readFile(out+'/sources/walking-roads-columns.json','utf8')),bytes=await readFile(out+'/sources/walking-roads-full.json'),raw=JSON.parse(bytes.toString('utf8'));
assert.equal(createHash('sha256').update(bytes).digest('hex'),doc.sourceSha256);assert.equal(raw.length,2142);assert.equal(doc.rows.length,meta.totalCount);
const counts:Record<string,number>={},warnings:Record<string,number>={},provinces:Record<string,number>={},dates=new Set<string>();const rows:any[]=[];
for(const row of doc.rows){
 const fields=row.sourceFields,original=raw[row.sourceRow-1];for(const c of meta.columList){if(/전화|연락|팩스/.test(c.columNm))continue;assert.deepEqual(fields[c.columNm],original[c.columCode]??null);}
 const holds:string[]=[],warn:string[]=[];
 const region=resolveFacilityRegion({province:String(fields['시도명']??''),address:[fields['시도명'],fields['시군구명'],fields['법정동명']].filter(Boolean).join(' ')},'2026-10-22');
 if(region.status!=='matched')holds.push('region_unresolved');else if(region.level!=='district'&&region.province!=='세종특별자치시')warn.push('district_unconfirmed');
 const values=['보행자전용도로시작점위도','보행자전용도로시작점경도','보행자전용도로종료점위도','보행자전용도로종료점경도'].map(k=>strictNumber(fields[k]));
 if(values.some(v=>v===null)||!(values[0]!>=32&&values[0]!<=40&&values[1]!>=124&&values[1]!<=132&&values[2]!>=32&&values[2]!<=40&&values[3]!>=124&&values[3]!<=132))holds.push('endpoint_format_invalid');
 const reference=fields['데이터기준일자'];if(!validDay(reference)||reference>'2026-10-22')holds.push('reference_date_invalid');else dates.add(reference);
 for(const k of ['평일운영시작시각','평일운영종료시각','주말운영시작시각','주말운영종료시각']){const s=fields[k];if(!s||!(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)||s==='24:00'))warn.push('schedule_missing_or_unrecognized');}
 for(const reason of new Set(holds))counts[reason]=(counts[reason]??0)+1;for(const w of new Set(warn))warnings[w]=(warnings[w]??0)+1;
 if(region.status==='matched')provinces[region.province!]=(provinces[region.province!]??0)+1;
 rows.push({...row,region,holds:[...new Set(holds)],warnings:[...new Set(warn)],stagingStatus:holds.length?'held':'reference_only'});
 assert.equal(row.geometry,null);assert.equal(row.currentlyOpen,'unknown');assert.equal(row.routeSafetyVerified,false);assert.equal(row.usedForRouting,false);
}
const summary={sourceRows:rows.length,referenceOnly:rows.filter(r=>!r.holds.length).length,held:rows.filter(r=>r.holds.length).length,holdReasons:counts,warningCounts:warnings,provinceLabels:provinces,provinceLabelCount:Object.keys(provinces).length,referenceDateRange:[...dates].sort().filter((_,i,a)=>i===0||i===a.length-1),fullOriginalConserved:true,geometryInferred:false,currentlyOpenVerified:false,usedForRouting:false,usageConditionsVerified:false,publicMapUseAllowed:false,license:'포털 일반정책 링크만 확인; 개별 가공·공개표시 허용범위 미확정',sourceUrl:doc.sourceUrl,sourceSha256:doc.sourceSha256};
await writeFile(out+'/walking-roads-reference-audit.jsonl',rows.map(r=>JSON.stringify(r)).join('\n')+'\n');await writeFile(out+'/walking-roads-audit-summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
