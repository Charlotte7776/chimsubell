import {readFile,writeFile,mkdir} from 'node:fs/promises';
const regions=JSON.parse(await readFile('src/data/nationalRegions.json','utf8'));
const provinces=[...new Set(regions.items.map((r:any)=>r.province))];
await writeFile('src/data/nationalRegionIndex.json',JSON.stringify({sourceUrl:regions.sourceUrl,sourceSheet:regions.sourceSheet,acquiredAt:regions.acquiredAt,provinces,rows:regions.items.map((r:any)=>[r.code,provinces.indexOf(r.province),r.district,r.town,r.nx,r.ny,r.lat,r.lng])}));
const result=JSON.parse(await readFile('../../../output/national-integration-20261021/acquisition-result.json','utf8'));
await mkdir('data',{recursive:true});await writeFile('data/weather-samples.json',JSON.stringify(result.weather));
console.log(JSON.stringify({weatherSamples:result.weather.length,forecastValid:result.weather.filter((r:any)=>r.forecastAt&&r.forecastAmount).length,forecastPartial:result.weather.filter((r:any)=>!r.forecastAt||!r.forecastAmount).length}));
