import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import dotenv from 'dotenv';
import {queryRegions,regionProvinces} from '../src/domain/nationalRegions';
import {validateShelterRecords} from '../src/domain/nationalShelters';
import {parseShelterPage} from '../src/server/shelterPage';
import {OfficialAlerts} from '../src/server/officialAlerts';
import {WeatherFeeds} from '../src/server/weatherFeeds';
import {DiagnosticClient,ProviderFailure} from '../src/server/providerDiagnostics';
const output=resolve('../../../output/national-integration-20261021');
const privateEnv=dotenv.parse(await readFile('.env','utf8'));
const key=(name:string)=>{const v=privateEnv[name]?.trim();if(!v)return undefined;try{return decodeURIComponent(v);}catch{return v;}};
const counts={shelter:0,weather:0,alerts:0}; const results:any={startedAt:new Date().toISOString(),counts,notes:['Local acquisition only; no production requests.','Provider account-wide remaining quota is not inferred from this task ledger.']};
await mkdir(output,{recursive:true});
// One bounded pass, no retries or replay. Refuse to overwrite a completed acquisition.
try{await readFile(resolve(output,'acquisition-result.json'));throw Error('ALREADY_ACQUIRED');}catch(e){if((e as any).code!=='ENOENT')throw e;}
const save=async()=>writeFile(resolve(output,'acquisition-result.json'),JSON.stringify(results,null,2));
try{
 if(!key('SAFETYDATA_SERVICE_KEY'))throw Error('SHELTER_AUTH_REQUIRED');
 const records:any[]=[];let expected=0;
 for(let page=1;page<=20;page++){
  const u=new URL('https://www.safetydata.go.kr/V2/api/DSSP-IF-10945');u.searchParams.set('serviceKey',key('SAFETYDATA_SERVICE_KEY')!);u.searchParams.set('pageNo',String(page));u.searchParams.set('numOfRows','1000');counts.shelter++;
  const response=await fetch(u,{signal:AbortSignal.timeout(20000),redirect:'error'});if(!response.ok)throw Error('SHELTER_HTTP_'+response.status);
  const parsed=parseShelterPage(await response.json());if(page===1){expected=parsed.totalCount;if(expected>20000)throw Error('SHELTER_LOCAL_CALL_CAP');}else if(expected!==parsed.totalCount)throw Error('SHELTER_TOTAL_CHANGED');
  records.push(...parsed.items);if(page>=Math.ceil(expected/1000))break;
 }
 const check=validateShelterRecords(records,expected);
 const nonnegative=(v:any)=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
 const snapshot={source:'행정안전부 이재민 임시주거시설',sourceUrl:'https://www.safetydata.go.kr/disaster-data/view?dataSn=1341',fetchedAt:new Date().toISOString(),totalCount:expected,invalidCount:check.invalidCount,
 items:check.records.map(r=>({id:String(r.ACMDFCLTY_SN),name:String(r.VT_ACMDFCLTY_NM).trim(),address:String(r.RN_DTL_ADRES||r.DTL_ADRES||'').trim(),province:String(r.KOREAN_CTPRVN_NM||'').trim(),district:String(r.SGG_RN||'').trim(),lat:Number(r.LA),lng:Number(r.LO),capacity:nonnegative(r.VT_ACMD_PSBL_NMPR),areaSquareMeters:nonnegative(r.FCLTY_AR)}))};
 await writeFile(resolve(output,'shelters-national.json'),JSON.stringify(snapshot));await mkdir('data',{recursive:true});await writeFile('data/shelters-national.json',JSON.stringify(snapshot));
 results.shelters={state:'received',totalCount:expected,validCount:snapshot.items.length,invalidCount:check.invalidCount,fetchedAt:snapshot.fetchedAt,blankProvince:snapshot.items.filter(r=>!r.province).length};
}catch(e){results.shelters={state:'error',code:e instanceof Error&&/^SHELTER_[A-Z0-9_]+$/.test(e.message)?e.message:'SHELTER_FETCH_OR_VALIDATION_FAILED'};}
console.log(JSON.stringify({shelters:results.shelters,counts}));
const alert=new OfficialAlerts({key:()=>key('SAFETYDATA_SERVICE_KEY'),reserve:async()=>{if(counts.alerts>=1)throw Error('CAP');counts.alerts++;}});
const alertResult=await alert.read(queryRegions.find(r=>r.province==='서울특별시'&&!r.district)!);
// No raw message text, personal contacts or provider response persisted by this acquisition.
results.alerts={state:alertResult.state,code:alertResult.code,totalCount:alertResult.totalCount,matchedCount:alertResult.items.length,fetchedAt:alertResult.fetchedAt,message:alertResult.message};
console.log(JSON.stringify({alerts:results.alerts,counts}));
const selected=regionProvinces.map(p=>queryRegions.find(r=>r.province===p&&!r.district)!).filter(Boolean);
for(const name of ['백령면','울릉읍','추자면']){const r=queryRegions.find(r=>r.town===name);if(r&&!selected.some(x=>x.code===r.code))selected.push(r);}
results.weather=[];
for(const region of selected){
 const diagnostics:any[]=[];
 const client=new DiagnosticClient(async()=>{if(counts.weather>=40)throw Error('LOCAL_CAP');counts.weather++;},d=>{diagnostics.push(d);});
 const feeds=new WeatherFeeds(client,{weatherKey:()=>{const k=key('KMA_SERVICE_KEY');if(!k)throw Error('KEY_MISSING');return k;},radarKey:()=>{throw Error('UNUSED');},grid:()=>({nx:region.nx,ny:region.ny}),base:cutoff=>{const d=new Date(Date.now()+32400000);if(d.getUTCMinutes()<cutoff)d.setUTCHours(d.getUTCHours()-1);return {baseDate:d.toISOString().slice(0,10).replaceAll('-',''),baseTime:String(d.getUTCHours()).padStart(2,'0')+'00'};},weatherTimeoutMs:15000});
 try{const w=await feeds.weather(region);results.weather.push({code:region.code,name:region.name,state:'received',...w});}
 catch(e){results.weather.push({code:region.code,name:region.name,state:'error',diagnostic:e instanceof ProviderFailure?e.diagnostic:undefined});}
 console.log(JSON.stringify({region:region.name,state:results.weather.at(-1).state,calls:counts.weather}));
 if(diagnostics.some(d=>d.stage==='configuration'||['30','31','32','20','22'].includes(d.resultCode)))break;
}
results.finishedAt=new Date().toISOString();await save();
console.log(JSON.stringify({finished:true,counts,weatherReceived:results.weather.filter((r:any)=>r.state==='received').length,weatherAttempted:results.weather.length}));
