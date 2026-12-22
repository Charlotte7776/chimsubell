import {readFile,writeFile} from 'node:fs/promises';import {performance} from 'node:perf_hooks';
import {queryRegions,regionProvinces} from '../src/domain/nationalRegions';
import {facilityMatches} from '../src/server/nationalService';
const snapshot=JSON.parse(await readFile('data/shelters-national.json','utf8'));
const regions=[queryRegions.find(r=>r.province==='전남광주통합특별시'&&!r.district)!,queryRegions.find(r=>r.province==='강원특별자치도'&&r.district==='원주시'&&!r.town)!,queryRegions.find(r=>r.province==='전북특별자치도'&&r.district==='전주시완산구'&&!r.town)!];
const results=[];
for(const r of regions){const started=performance.now();const response=await fetch('http://127.0.0.1:43196/api/national/region?code='+r.code);const b=await response.json();const expected=snapshot.items.filter((i:any)=>facilityMatches(r,i)).length;if(response.status!==200||b.shelters.matchedCount!==expected||b.shelters.unmappedNationalCount!==2||b.shelters.districtHeldCount!==2||b.shelters.fetchedAt!==snapshot.fetchedAt)throw Error('API scope mismatch');results.push({name:r.name,expected,received:b.shelters.matchedCount,unmapped:b.shelters.unmappedNationalCount,districtHeld:b.shelters.districtHeldCount,state:b.shelters.state,elapsedMs:Math.round(performance.now()-started)});}
const bad=await fetch('http://127.0.0.1:43196/api/national/region?code=unknown');if(bad.status!==400)throw Error('Invalid region accepted');
const counts=regionProvinces.map(province=>{const r=queryRegions.find(r=>r.province===province&&!r.district)!;return {province,count:snapshot.items.filter((i:any)=>facilityMatches(r,i)).length};});if(counts.reduce((s,r)=>s+r.count,0)!==15909)throw Error('Province totals do not reconcile');
const result={localOnly:true,providerApiCalls:0,results,invalidQueryStatus:bad.status,counts};await writeFile('../../../output/shelter-code-match-20261021/api-verification.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
