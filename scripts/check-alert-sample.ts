import fs from 'node:fs/promises';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {parseAlertPage} from '../src/server/officialAlerts';
const root=path.resolve('../../..'),out=path.join(root,'output/national-readiness-20261022');
const python='./local/python.exe';
const r=spawnSync(python,['-c',"import csv,json,sys; print(json.dumps(list(csv.DictReader(open(sys.argv[1],encoding='utf-8-sig'))),ensure_ascii=True))",path.join(out,'sources/alerts-public-sample.csv')],{encoding:'utf8',windowsHide:true});
if(r.status!==0)throw Error('Public sample conversion failed');
const rawRows=JSON.parse(r.stdout),hasExplanatoryHeader=rawRows[0]?.SN==='일련번호'&&rawRows[0]?.CRT_DT==='생성일시';
const rows=hasExplanatoryHeader?rawRows.slice(1):rawRows,manifest=JSON.parse(await fs.readFile(out+'/download-manifest.json','utf8'));
const acquiredAt=manifest.find((x:any)=>x.file==='sources/alerts-public-sample.csv').at;
let result:any={kind:'offline-public-sample-contract-check',inputRows:rows.length,explanatoryHeaderRows:hasExplanatoryHeader?1:0,sourceTimestamp:acquiredAt,liveApiRequested:false,liveReceiptVerified:false,syntheticEnvelope:true,rawMessageBodiesWritten:false};
try{const parsed=parseAlertPage({header:{resultCode:'00'},totalCount:rows.length,body:rows},Date.parse(acquiredAt));result={...result,passed:true,parsedRows:parsed.items.length};}
catch(e){result={...result,passed:false,safeCode:e instanceof Error&&/^ALERT_/.test(e.message)?e.message:'OFFLINE_SAMPLE_PARSE_FAILED'};}
await fs.writeFile(out+'/alert-sample-contract.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(!result.passed)process.exitCode=1;
