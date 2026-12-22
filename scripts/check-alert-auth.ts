import {readFile,writeFile} from 'node:fs/promises';import dotenv from 'dotenv';
import {OfficialAlerts} from '../src/server/officialAlerts';import {queryRegions} from '../src/domain/nationalRegions';
const env=dotenv.parse(await readFile('.env','utf8'));
let key=env.SAFETYDATA_SERVICE_KEY;try{key=decodeURIComponent(key);}catch{}
let calls=0;const provider=new OfficialAlerts({key:()=>key,reserve:async()=>{if(calls++)throw Error('CAP');}});
const r=await provider.read(queryRegions.find(r=>r.province==='서울특별시'&&!r.district)!);
const safe={checkedAt:new Date().toISOString(),calls,state:r.state,code:r.code,totalCount:r.totalCount,matchedCount:r.items.length,message:r.message};
await writeFile('../../../output/national-integration-20261021/alert-auth-check.json',JSON.stringify(safe,null,2));console.log(JSON.stringify(safe));
