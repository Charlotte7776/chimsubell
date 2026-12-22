import {readFile,writeFile,readdir} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {resolveFacilityRegion,facilityRegionSource} from '../src/server/facilityRegionResolver';
import {facilityProvince as previousProvince} from '../../../national-integration-20261021/app/src/server/nationalService';
const previous='../../../output/national-integration-20261021',output='../../../output/shelter-code-match-20261021';
const source=JSON.parse(await readFile(previous+'/shelters-national.json','utf8'));
const raw=new Map<string,any>();for(const f of await readdir(previous+'/sources/shelter-pages')){if(!/^page-\d+\.json$/.test(f))continue;const page=JSON.parse(await readFile(previous+'/sources/shelter-pages/'+f,'utf8'));for(const row of page.items){const id=String(row.ARCD)+':'+String(row.ACMDFCLTY_SN);if(raw.has(id))throw Error('Duplicate source facility');raw.set(id,row);}}
const counters:Record<string,number>={};const previouslyUnmatched:any[]=[],newlyHeld:any[]=[];const all:any[]=[];
for(const item of source.items){
 const original=raw.get(item.id);if(!original)throw Error('Missing original row');
 const augmented={...item,roadAddress:String(original.RN_DTL_ADRES||'').trim(),lotAddress:String(original.DTL_ADRES||'').trim()};
 const regionResolution=resolveFacilityRegion(augmented,'2026-10-21');
 const row={...augmented,regionResolution};all.push(row);
 const old=previousProvince(item);const key=regionResolution.status==='matched'?(regionResolution.transitionRows.length?'official_transition':'official_code'):'held:'+regionResolution.reason;counters[key]=(counters[key]||0)+1;
 const audit={id:item.id,name:item.name,regionCode:item.regionCode,previouslyMatched:!!old,originalProvince:item.province,originalAddress:item.address,roadAddress:augmented.roadAddress,lotAddress:augmented.lotAddress,resolution:regionResolution};
 if(!old)previouslyUnmatched.push(audit);if(old&&regionResolution.status==='unresolved')newlyHeld.push(audit);
}
const held=all.filter(r=>r.regionResolution.status==='unresolved');
const summary={sourceCount:source.totalCount,coordinateAccepted:all.length,coordinateRejected:source.invalidCount,previousMatched:source.items.length-previouslyUnmatched.length,previousHeld:previouslyUnmatched.length,recovered:previouslyUnmatched.filter(r=>r.resolution.status==='matched').length,stillHeld:previouslyUnmatched.filter(r=>r.resolution.status==='unresolved').length,newlyHeld:newlyHeld.length,matched:all.length-held.length,unmatched:held.length,counters,provinceOnly:all.filter(r=>r.regionResolution.level==='province').length,retiredCodeDistrictHeld:all.filter(r=>r.regionResolution.method==='retired_code_province_only').length,facilitySourceFetchedAt:source.fetchedAt,officialSource:facilityRegionSource};
await writeFile(output+'/reconciliation-summary.json',JSON.stringify(summary,null,2));await writeFile(output+'/previously-held-audit.json',JSON.stringify(previouslyUnmatched,null,2));await writeFile(output+'/newly-held-audit.json',JSON.stringify(newlyHeld,null,2));
const matchedSnapshot={...source,regionLinkedAt:new Date().toISOString(),regionCodeSource:facilityRegionSource,items:all};
await writeFile(output+'/shelters-national-reconciled.json',JSON.stringify(matchedSnapshot));
await writeFile('data/shelters-national.json',JSON.stringify(matchedSnapshot));
console.log(JSON.stringify(summary,null,2));console.log(JSON.stringify({remainingExamples:previouslyUnmatched.filter(r=>r.resolution.status==='unresolved').slice(0,8),newlyHeld:newlyHeld.slice(0,6)},null,2));
