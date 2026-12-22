import {readFile,writeFile,mkdir} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import registry from '../src/data/officialFacilityRegions.json';
import {resolveFacilityRegion} from '../src/server/facilityRegionResolver';
import {validatePublicStructure,type StructureKind} from '../src/server/publicStructureValidation';
const previous='../../../output/national-readiness-20261022',out='../../../output/held-evidence-review-20261022';await mkdir(out,{recursive:true});
const hash=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex');
const baseline='../../../work/national-readiness-20261022/app/src/server/facilityRegionResolver.ts';
const sources:any[]=[];const summaries:any[]=[];const output:any[]=[];const holds:any[]=[];const assertions:any[]=[];
for(const [prefix,kind,expected] of [['national-pump','drainage_pump',771],['national-overpass','pedestrian_overpass',1429]] as const){
 const file=`${previous}/${prefix}-table.json`,bytes=await readFile(file),doc=JSON.parse(bytes.toString('utf8'));
 const rawFile=`${previous}/sources/${prefix}-full.json`,rawBytes=await readFile(rawFile),rawRows=JSON.parse(rawBytes.toString('utf8'));
 const columns=JSON.parse(await readFile(`${previous}/sources/${prefix==='national-pump'?'national-pump-columns-correct':'national-overpass-columns'}.json`,'utf8')).columList;
 assert.equal(hash(rawBytes),doc.sourceSha256);assert.equal(doc.rows.length,expected);assert.equal(rawRows.length,expected);
 const counts:Record<string,number>={},warnings:Record<string,number>={},reasons:Record<string,number>={},provinces:Record<string,number>={};const duplicate=new Map<string,string>();
 let migrated=0,provinceOnly=0,duplicates=0,singleLevel=0,districtHeld=0;
 for(const r of doc.rows){
  assert(r.sourceRow>=1&&r.sourceRow<=expected);
  const raw=rawRows[r.sourceRow-1];for(const col of columns){if(/전화|연락|팩스/.test(col.columNm))continue;assert.deepEqual(r[col.columNm],raw[col.columCode]);}
  const result=validatePublicStructure(kind as StructureKind,r,{url:doc.sourceUrl,sha256:doc.sourceSha256,row:r.sourceRow});
  const prior=duplicate.get(result.exactRecordFingerprint);if(prior){result.duplicateOf=prior;result.warnings.push('exact_source_record_duplicate');duplicates++;}else duplicate.set(result.exactRecordFingerprint,result.id);
  const key=result.stagingStatus==='held'?'held':result.regionResolution.level==='district'?'district_reference':'province_reference';counts[key]=(counts[key]||0)+1;
  if(result.regionResolution.method==='historical_text_transition')migrated++;
  if(result.regionResolution.level==='province')provinceOnly++;
  if(result.districtApplicability==='single_level_official_municipality')singleLevel++;
  if(result.regionResolution.level==='province'&&result.districtApplicability==='unconfirmed')districtHeld++;
  for(const reason of result.holds)reasons[reason]=(reasons[reason]||0)+1;
  for(const warning of result.warnings)warnings[warning]=(warnings[warning]||0)+1;
  if(result.stagingStatus==='reference_only'){const p=result.regionResolution.province!;provinces[p]=(provinces[p]||0)+1;}
  if(result.stagingStatus==='held'||result.regionResolution.level==='province')holds.push({id:result.id,kind,name:result.name,sourceRow:r.sourceRow,holds:result.holds,warnings:result.warnings,regionResolution:result.regionResolution});
  assert.equal(result.riskScoreUseAllowed,false);assert.equal(result.routeSafetyVerified,false);assert.equal(result.currentOpening,'unknown');assert.equal(result.liveOperatingState,'unknown');assert.equal(result.coordinate.administrativeBoundaryVerified,false);
  assert.deepEqual(result.sourceFields,r);output.push(result);
 }
 summaries.push({dataset:prefix,kind,sourceRows:expected,counts,officialHistoricalTextTransitions:migrated,provinceOnly,singleLevelMunicipality:singleLevel,districtStillUnconfirmed:districtHeld,exactRecordDuplicates:duplicates,heldReasons:reasons,warningCounts:warnings,provinceCounts:provinces});
 sources.push({file,sha256:hash(bytes),rawFile,rawSha256:hash(rawBytes)});
}
assert.equal(new Set(output.map(r=>r.id)).size,2200);assert.equal(output.length,2200);
const officialRaw=await readFile('../../../output/shelter-code-match-20261021/sources/mois-legal-codes.download');assert.equal(hash(officialRaw),registry.sourceSha256);
const candidate=await readFile('../../../output/radar-recovery-20261018/rainpath-source-candidate-20261018.tgz');assert.equal(hash(candidate),'4af2270b15ef505f5fa0931c206d57240a426ab18e4e8d94b102b5ced422303b');
assertions.push({name:'all_2200_source_rows_reconciled_with_original_download',passed:true},{name:'unique_source_ids_and_no_dropped_rows',passed:true},{name:'source_fields_coordinates_reference_dates_unchanged',passed:true},{name:'no_provider_codes_used_as_region_codes',passed:output.every(r=>!r.providerAgencyCodeUsedAsRegionCode)},{name:'current_opening_operation_vacancy_route_safety_not_inferred',passed:true},{name:'official_code_archive_hash_verified',passed:true},{name:'frozen_release_candidate_unchanged',passed:true});
const baselineHash=hash(await readFile(baseline));
await writeFile(out+'/structures-reference.jsonl',output.map(r=>JSON.stringify(r)).join('\n')+'\n');
await writeFile(out+'/held-structure-audit.json',JSON.stringify(holds,null,2));
const summary={dateKst:'2026-10-22',sourceRows:output.length,summaries,sources,officialCodeSource:{url:registry.sourceUrl,sha256:registry.sourceSha256,acquiredAt:registry.acquiredAt},baselineResolverSha256:baselineHash,checks:assertions,productionTouched:false,evaluationSamplesAccepted:0,syntheticFixturesInActualData:0,notes:['Administrative names/codes matched, not point-in-boundary geometry verification.','Province-only matches retain district_unconfirmed.','Historical text moves only through unique effective official transitions; no guessed typo fixes.','Pumps are not guaranteed functioning; pedestrian overpasses are not underpasses or certified evacuation routes.','All records are reference-only staging or held, never inputs to operational risk scoring.']};
await writeFile(out+'/structure-validation.json',JSON.stringify(summary,null,2));console.log(JSON.stringify({total:output.length,summaries:summaries.map(({provinceCounts,...r})=>r),checks:assertions}));
