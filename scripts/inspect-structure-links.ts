import {readFile} from 'node:fs/promises';
import {resolveFacilityRegion} from '../src/server/facilityRegionResolver';
const root='../../../output/national-readiness-20261022';
for(const kind of ['national-pump','national-overpass']){
 const doc=JSON.parse(await readFile(`${root}/${kind}-table.json`,'utf8'));
 const counts:Record<string,number>={};const held:any[]=[];
 for(const r of doc.rows){
  const input={province:String(r['시도명']||''),address:[r['시도명'],r['시군구명']].filter(Boolean).join(' ')||r['소재지도로명주소']||r['소재지지번주소']||'',roadAddress:String(r['소재지도로명주소']||''),lotAddress:String(r['소재지지번주소']||'')};
  const v=resolveFacilityRegion(input,'2026-10-22');const k=v.status==='matched'?`${v.level}:${v.method}:${v.reason}`:`held:${v.reason}`;counts[k]=(counts[k]||0)+1;
  if(v.status!=='matched'||v.level!=='district')held.push({row:r.sourceRow,name:r['시설명']||r['육교명'],declaredProvince:r['시도명'],declaredDistrict:r['시군구명'],roadHead:input.roadAddress.split(' ').slice(0,3).join(' '),lotHead:input.lotAddress.split(' ').slice(0,3).join(' '),result:v});
 }
 console.log(JSON.stringify({kind,total:doc.rows.length,counts,held},null,2));
}
