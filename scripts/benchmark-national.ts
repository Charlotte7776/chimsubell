import {performance} from 'node:perf_hooks';import fs from 'node:fs';
import {queryRegions} from '../src/domain/nationalRegions';
import {facilitySummary,type NationalFacility} from '../src/server/nationalService';
const out='../../../output/national-ui-quality-20261023',tag=process.argv[2]??'before';
const regions=['서울특별시','부산광역시','경기도','제주특별자치도','충청남도','경상북도'].map(p=>queryRegions.find(r=>r.province===p&&r.district&&!r.town)!);
const rows:NationalFacility[]=Array.from({length:50000},(_,i)=>{const r=regions[i%regions.length];return {id:'synthetic:'+i,name:'합성 성능 시험시설 '+i,address:r.name+' 합성로',province:r.province,district:r.district,lat:r.lat,lng:r.lng,capacity:null};});
const snapshot={fetchedAt:new Date().toISOString(),totalCount:rows.length,invalidCount:0,items:rows};
facilitySummary(regions[0],{...snapshot,totalCount:100,items:rows.slice(0,100)});
const samples=[];for(let i=0;i<5;i++){const start=performance.now(),result=facilitySummary(regions[i%regions.length],snapshot);samples.push({ms:performance.now()-start,matchedCount:result.matchedCount,returnedRows:result.items.length});}
const sorted=samples.map(x=>x.ms).sort((a,b)=>a-b);const result={at:new Date().toISOString(),synthetic:true,sourceRows:rows.length,runs:samples,medianMs:sorted[2],maxMs:sorted.at(-1),heapUsedMB:process.memoryUsage().heapUsed/1024/1024,warning:'Local synthetic server processing only; not live API or map-SDK rendering performance.'};
fs.writeFileSync(out+'/performance-'+tag+'.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
