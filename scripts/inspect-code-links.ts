import {readFile,writeFile} from 'node:fs/promises';
import {facilityProvince} from '../../../national-integration-20261021/app/src/server/nationalService';
import {canonicalProvince} from '../src/domain/nationalRegions';
const root='../../../output/shelter-code-match-20261021/';
const official=JSON.parse(await readFile(root+'sources/mois-legal-codes.json','utf8'));
const lookup=new Map<string,any>(official.items.map((r:any)=>[r.code,r]));
const snapshot=JSON.parse(await readFile('data/shelters-national.json','utf8'));
const groups:Record<string,number>={};const examples:Record<string,any[]>={};
for(const s of snapshot.items){if(facilityProvince(s))continue;const code=lookup.get(s.regionCode);const key=code?.active?(!s.province?'blank-province':'province:'+s.province):'retired-code';groups[key]=(groups[key]||0)+1;(examples[key]??=[]);if(examples[key].length<3)examples[key].push({id:s.id,regionCode:s.regionCode,official:code,suppliedProvince:s.province,address:s.address});}
const retired=snapshot.items.filter((s:any)=>!lookup.get(s.regionCode)?.active).map((s:any)=>({id:s.id,regionCode:s.regionCode,official:lookup.get(s.regionCode),province:s.province,address:s.address}));
await writeFile(root+'initial-inspection.json',JSON.stringify({groups,examples,retired},null,2));console.log(JSON.stringify({groups,examples,retired},null,2));
