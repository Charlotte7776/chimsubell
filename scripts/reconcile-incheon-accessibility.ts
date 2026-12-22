import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {reconcileShelterAccessibility,type AccessibilitySourceRow} from '../src/validation/shelterAccessibilityJoin';
import {INCHEON_ACCESSIBILITY_URL,type DatedShelterAccessibility} from '../src/domain/shelterAccessibility';
const output=resolve('../../../output/national-completion-20261025');
const rows=JSON.parse(await readFile(resolve('../../../output/incheon-accessibility-join-20261025/source-rows.json'),'utf8')) as AccessibilitySourceRow[];
const snapshot=JSON.parse(await readFile('data/shelters-national.json','utf8'));
const decisions=reconcileShelterAccessibility(rows,snapshot.items);
const count=(values:string[])=>values.reduce((r,v)=>(r[v]=(r[v]??0)+1,r),{} as Record<string,number>);
const summary={sourceRows:rows.length,nationalValidRows:snapshot.items.length,nationalTotalRows:snapshot.totalCount,
 nationalFetchedAt:snapshot.fetchedAt,matched:decisions.filter(r=>r.status==='matched').length,held:decisions.filter(r=>r.status==='held').length,
 reasons:count(decisions.map(r=>r.reason)),byDistrict:Object.fromEntries([...new Set(rows.map(r=>r.district))].map(d=>[d,{total:rows.filter(r=>r.district===d).length,matched:rows.filter(r=>r.district===d&&decisions.find(x=>x.sourceRow===r.sourceRow)?.status==='matched').length}]))};
await writeFile(resolve(output,'join-review.json'),JSON.stringify({summary,decisions},null,2));
const identity=(item:any)=>JSON.stringify([item.id,item.name,item.address,item.province,item.regionCode??'',item.roadAddress??'',item.lotAddress??'']);
const links=decisions.filter(d=>d.status==='matched').map(d=>{
 const row=rows.find(r=>r.sourceRow===d.sourceRow)!;const target=snapshot.items.find((t:any)=>t.id===d.targetId)!;
 const reference:DatedShelterAccessibility={kind:'dated_accessibility_reference',source:'인천광역시',sourceUrl:INCHEON_ACCESSIBILITY_URL,license:'공공누리 출처표시',referenceMonth:'2025-03',publicationDate:'2025-04-01',sourceRow:row.sourceRow,detailBuilding:row.detailBuilding,entranceAccessibility:row.entranceAccessibility,accessibleToilet:row.accessibleToilet,currentOpening:'unknown',vacancy:'unknown',entranceLocation:'unverified',walkingAccess:'unverified'};
 return {facilityId:target.id,targetIdentity:identity(target),reference};
});
const registry={version:1,sourceSha256:'a98599abbdb064c1c6663efb43156c39803e182b73c6fd6d74daba0d5f2b4be1',sourceReferenceMonth:'2025-03',sourceRows:613,matched:links.length,held:rows.length-links.length,links};
await writeFile('src/data/incheonShelterAccessibility.json',JSON.stringify(registry));
console.log(JSON.stringify(summary));
