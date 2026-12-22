import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import dotenv from 'dotenv';
import {parseShelterPage} from '../src/server/shelterPage';
import {validateShelterRecords,shelterRecordId} from '../src/domain/nationalShelters';
const output=resolve('../../../output/national-integration-20261021');
const env=dotenv.parse(await readFile('.env','utf8'));
let key=env.SAFETYDATA_SERVICE_KEY.trim();try{key=decodeURIComponent(key);}catch{}
const records:any[]=[];let total=0,calls=0;
await mkdir(resolve(output,'sources/shelter-pages'),{recursive:true});
for(let page=1;page<=20;page++){
 const file=resolve(output,`sources/shelter-pages/page-${page}.json`);let p:any;
 try{p=JSON.parse(await readFile(file,'utf8'));}catch(e){if((e as any).code!=='ENOENT')throw e;
 const u=new URL('https://www.safetydata.go.kr/V2/api/DSSP-IF-10945');u.searchParams.set('serviceKey',key);u.searchParams.set('numOfRows','1000');u.searchParams.set('pageNo',String(page));calls++;
 const response=await fetch(u,{signal:AbortSignal.timeout(20000),redirect:'error'});if(!response.ok)throw Error('SHELTER_HTTP');const parsed=parseShelterPage(await response.json());
 // Whitelist only public facility fields; no phone, contact or authentication fields.
 p={totalCount:parsed.totalCount,fetchedAt:new Date().toISOString(),items:parsed.items.map(r=>Object.fromEntries(['ARCD','ACMDFCLTY_SN','VT_ACMDFCLTY_NM','RN_DTL_ADRES','DTL_ADRES','KOREAN_CTPRVN_NM','SGG_RN','LA','LO','VT_ACMD_PSBL_NMPR','FCLTY_AR'].map(k=>[k,r[k]??null])))};
 await writeFile(file,JSON.stringify(p));}
 if(page===1){total=p.totalCount;if(total>20000)throw Error('LOCAL_CALL_CAP');}else if(total!==p.totalCount)throw Error('TOTAL_CHANGED');records.push(...p.items);if(page>=Math.ceil(total/1000))break;
}
const frequencies=new Map<string,number>();for(const r of records){const id=shelterRecordId(r);frequencies.set(id,(frequencies.get(id)||0)+1);}
const summary={calls,totalCount:total,received:records.length,duplicateCompositeKeys:[...frequencies.values()].filter(n=>n>1).length};
await writeFile(resolve(output,'shelter-acquisition.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
const checked=validateShelterRecords(records,total);
const numeric=(v:any)=>v!==null&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const snapshot={source:'행정안전부 이재민 임시주거시설',sourceUrl:'https://www.safetydata.go.kr/disaster-data/view?dataSn=1341',fetchedAt:new Date().toISOString(),totalCount:total,invalidCount:checked.invalidCount,items:checked.records.map(r=>({id:shelterRecordId(r),sourceId:String(r.ACMDFCLTY_SN),regionCode:String(r.ARCD),name:String(r.VT_ACMDFCLTY_NM).trim(),address:String(r.RN_DTL_ADRES||r.DTL_ADRES||'').trim(),province:String(r.KOREAN_CTPRVN_NM||'').trim(),district:String(r.SGG_RN||'').trim(),lat:Number(r.LA),lng:Number(r.LO),capacity:numeric(r.VT_ACMD_PSBL_NMPR),areaSquareMeters:numeric(r.FCLTY_AR)}))};
await mkdir('data',{recursive:true});await writeFile('data/shelters-national.json',JSON.stringify(snapshot));await writeFile(resolve(output,'shelters-national.json'),JSON.stringify(snapshot));console.log(JSON.stringify({valid:snapshot.items.length,invalid:checked.invalidCount,blankProvince:snapshot.items.filter(r=>!r.province).length}));
