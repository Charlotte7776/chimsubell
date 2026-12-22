import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {reviewDesignationTable,compareFacilityDesignation} from '../src/validation/facilityDesignation';

if(!process.argv[2])throw new Error('조사 출력 폴더를 명시하세요.');
const out=resolve(process.argv[2]),sources=join(out,'sources');await mkdir(sources,{recursive:true});
const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),contest=resolve(app,'../../..'),json=async(path:string)=>JSON.parse(await readFile(path,'utf8'));
const raw=await json(join(sources,'geoje-flood-shelters-tables.json'));
if(raw.tables.length!==4)throw new Error('공식 문서의 표 구조 변경 확인 필요');
const reviews=raw.tables.slice(1).map((table:any,index:number)=>reviewDesignationTable(table,index+1,[84,33,5][index])),records=reviews.flatMap(review=>review.records),quarantined=reviews.flatMap(review=>review.quarantined);
const stageTotals=[1,2,3].map(stage=>{
  const registeredCapacity=records.filter(r=>r.stage===stage).reduce((total,row)=>total+row.registeredCapacity,0),declaredCapacity=[5749,13545,271][stage-1];
  return {stage,declaredCount:[84,33,5][stage-1],identifiedRecords:records.filter(r=>r.stage===stage).length,registeredCapacity,declaredCapacity,capacitySumMatches:registeredCapacity===declaredCapacity,sourceReconciliationNeeded:reviews[stage-1].quarantined.length>0||registeredCapacity!==declaredCapacity};
});
const cachePath=resolve(contest,'04_데이터_가공/거제_시범지역_2026-09-06/shelters_pilot.geojson'),cache=await json(cachePath),crosswalk=cache.features.map((f:any)=>({cacheId:f.properties.id,name:f.properties.name,cachedAddress:f.properties.address,cachedRegisteredCapacity:f.properties.capacity,
  references:compareFacilityDesignation(f.properties,records),currentOpeningVerified:false,currentVacancyVerified:false,entranceVerified:false}));
const notice='https://www.geoje.go.kr/bangjae/board/view.geoje?boardId=BBS_0000109&menuCd=DOM_000009505001000000&contentsSid=9439&paging=ok&startPage=1&dataSid=306481833';
const sourceRecords=[];
for(const source of [
  {name:'geoje-shelter-notice.html',url:notice,meaning:'Official 2026-09-11 wind/flood evacuation designation notice'},
  {name:'flood-trace-catalogue.html',url:'https://www.safetydata.go.kr/disaster-data/view?dataSn=108',meaning:'Metadata only, no authenticated API request or flood records'},
  {name:'geoje-disaster-daily-index.html',url:'https://www.geoje.go.kr/bangjae/board/list.geoje?boardId=BBS_0000445&menuCd=DOM_000009505003000000&contentsSid=10188&cpath=%2Fbangjae',meaning:'Public daily-report index; latest visible entry dated 2017-09-27, not evidence for 2024/2026 event'},
]){
  try{
    const response=await fetch(source.url,{signal:AbortSignal.timeout(15000)}),bytes=Buffer.from(await response.arrayBuffer());
    if(!response.ok||bytes.length>4_000_000)throw new Error('공개 페이지 수집 실패');
    await writeFile(join(sources,source.name),bytes);sourceRecords.push({...source,retrievedAt:new Date().toISOString(),httpStatus:response.status,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),file:source.name,admittedAsTruth:false});
  }catch{sourceRecords.push({...source,retrievedAt:new Date().toISOString(),fetchFailed:true,admittedAsTruth:false});}
}
const facility={checkedAt:new Date().toISOString(),sourceUrl:notice,sourcePublishedOn:'2026-09-11',documentReferenceMonth:'2026-09',sha256:raw.sha256,stageTotals,quarantined,
  sourceMeaning:'Designated disaster evacuation places, with activation stages and registered capacity. NOT evidence that any place is currently open, reachable, or has vacancies.',
  documentActivationStages:['피해발생 우려: 인근 마을회관·경로당·면동사무소·교회 등 1차 장소','장기화·중규모 피해 우려: 인근 학교 등 2차 임시주거시설','장기화·대규모 피해 우려: 대규모 3차 임시주거시설'],
  cache:{path:cachePath,sha256:createHash('sha256').update(await readFile(cachePath)).digest('hex'),records:cache.features.length,
    sameNameAndAddress:crosswalk.filter((row:any)=>row.references.some((r:any)=>r.sameNameAndRoadAddress)).length,
    noExactName:crosswalk.filter((row:any)=>row.references.length===0).length,
    capacityConflicts:crosswalk.filter((row:any)=>row.references.some((r:any)=>r.sameNameAndRoadAddress&&r.capacityChanged)).length},crosswalk,
  currentOpeningEvidence:0,currentVacancyEvidence:0,surveyedEntrances:0,currentAccessEvidence:0,
  unmet:['Activation/open/close time and confirming agency','Entrance/exit coordinates and accessible approach road','Dated remaining-place counts separate from registered capacity','Freshness period and change/closure notification'],
  policy:{currentOperationUpdated:false,productionChanged:false,soakChanged:false}};
const history={checkedAt:new Date().toISOString(),catalogueUrl:'https://www.safetydata.go.kr/disaster-data/view?dataSn=108',catalogueObservedInChrome:{title:'행정안전부_침수흔적도',catalogueDataUpdatedOn:'2025-06-04',advertisedRefresh:'1일',sampleLimit:100,authenticatedApiRequiredForRemainingData:true,service:'DSSP-IF-00117'},
  findings:['Public download contains first 100 rows, not a Geoje-filtered complete dataset','Daily advertised refresh is not proof of 2026 event coverage; catalogue displayed 2025-06-04','CRS, depth units, time zone/sentinel values and historical availability timestamps are not defined by the visible field table','Public page describes KOGL type 3 for public-agency data; modification/redistribution permission must be clarified before reuse','The Geoje public daily-report index has latest visible record 2017-09-27, not requested 2024/2026 flood truth','Existing 2024-09 flood-trace contract is proof that a deliverable was commissioned, not the deliverable polygons or onset times'],
  actualGeojeFloodLabels:0,actualGeojeDryLabels:0,exactHistoricalClosureSegments:0,newTruthRecords:0,recall:null,falsePositiveRate:null,warningLeadTimeMinutes:null,
  nextRequestedFields:['2024-09 / 2026-08 Geoje flood polygons with CRS and source IDs','Inspected non-flooded polygons and inspection windows, not absence of reports','Exact or bounded onset/end times, measured versus estimated depth, units and missing codes','Controlled road line/polygon with start/release times and matching road-version IDs','Original release/first-available/revision timestamps','Explicit terms for normalization, analysis and submission/report illustrations'],
  boundaries:{newAccountOrKey:false,formalSubmission:false,authenticatedApiCalls:0,riverDataOrBasinWork:false,productionChanged:false,soakChanged:false}};
await writeFile(join(out,'facility-designations.review.json'),JSON.stringify({source:facility.sourceUrl,sourceSha256:raw.sha256,referenceMonth:'2026-09',stageTotals,quarantined,records},null,2));
await writeFile(join(out,'facility-evidence-audit.json'),JSON.stringify(facility,null,2));await writeFile(join(out,'historical-evidence-audit.json'),JSON.stringify(history,null,2));await writeFile(join(out,'public-source-manifest.json'),JSON.stringify(sourceRecords,null,2));
console.log(JSON.stringify({out,stageTotals,cache:facility.cache,currentOpeningEvidence:0,surveyedEntrances:0,newHistoricalTruthRecords:0,sourceDocuments:sourceRecords.map(s=>({name:s.name,ok:!('fetchFailed' in s)})),productionChanged:false,soakChanged:false}));
