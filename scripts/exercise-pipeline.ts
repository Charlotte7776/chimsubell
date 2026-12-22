import {readFile,writeFile,mkdir,copyFile,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]);await mkdir(root,{recursive:true});
const inputs=join(root,'inputs');await mkdir(inputs,{recursive:true});
const fixture=resolve('tests/fixtures/validation'),baseManifest=JSON.parse(await readFile(join(fixture,'manifest.json'),'utf8'));
for(const file of ['flood.geojson','dry.geojson','closures.geojson','roads.geojson','observations.csv','experiment.json'])await copyFile(join(fixture,file),join(inputs,file));
const at=(h:string)=>`2026-08-17T${h}:00+09:00`;
const defaults=baseManifest.layers[0].defaults;
// An entirely synthetic SHP/DBF/PRJ/CPG set exercises the real parser, not a mock parser.
const coordinates=[[128,35],[128,35.01],[128.01,35.01],[128.01,35],[128,35]],bodyBytes=48+coordinates.length*16;
const bytes=Buffer.alloc(108+bodyBytes);bytes.writeInt32BE(9994,0);bytes.writeInt32BE(bytes.length/2,24);bytes.writeInt32LE(1000,28);bytes.writeInt32LE(5,32);
[128,35,128.01,35.01].forEach((n,i)=>bytes.writeDoubleLE(n,36+i*8));bytes.writeInt32BE(1,100);bytes.writeInt32BE(bodyBytes/2,104);bytes.writeInt32LE(5,108);
[128,35,128.01,35.01].forEach((n,i)=>bytes.writeDoubleLE(n,112+i*8));bytes.writeInt32LE(1,144);bytes.writeInt32LE(coordinates.length,148);bytes.writeInt32LE(0,152);
coordinates.forEach((p,i)=>{bytes.writeDoubleLE(p[0],156+i*16);bytes.writeDoubleLE(p[1],164+i*16);});
const dbf=Buffer.alloc(77,32);dbf.fill(0,0,65);dbf[0]=3;dbf.writeUInt32LE(1,4);dbf.writeUInt16LE(65,8);dbf.writeUInt16LE(11,10);dbf.write('id',32);dbf[43]=67;dbf[48]=10;dbf[64]=13;dbf.write('shape-1',66);dbf[76]=26;
const prj='GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';
await writeFile(join(inputs,'footprint.shp'),bytes);await writeFile(join(inputs,'footprint.dbf'),dbf);await writeFile(join(inputs,'footprint.prj'),prj);await writeFile(join(inputs,'footprint.cpg'),'UTF-8');
const manifest={version:1,layers:[...baseManifest.layers,{file:'footprint.shp',kind:'flood',defaults:{...defaults,areaId:'shp-only',startAt:at('10:00'),endAt:at('11:00'),availableAt:at('10:10')}}]};
await writeFile(join(inputs,'manifest.json'),JSON.stringify(manifest,null,2));
const checks:any[]=[];
async function cli(name:string,args:string[],expectedCode:number){const out=join(root,name);const r=await new Promise<{code:number,log:string}>((done,reject)=>{let log='';const child=spawn(process.execPath,['--import','tsx','scripts/validate-data.ts',...args,'--out',out],{windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);child.on('error',reject);child.on('exit',code=>done({code:code??-1,log}));});await writeFile(join(root,name+'.log'),r.log);assert.equal(r.code,expectedCode,name+': '+r.log);return out;}
const args=['--manifest',join(inputs,'manifest.json'),'--experiment',join(inputs,'experiment.json')];
const normal=await cli('01-three-formats',args,0),bundle=JSON.parse(await readFile(join(normal,'normalized.json'),'utf8')),report=JSON.parse(await readFile(join(normal,'report.json'),'utf8'));
assert.equal(bundle.records.length,26);assert.equal(bundle.files.length,9);assert.equal(report.actual.labeled,0);assert.equal(report.actual.recall,null);assert.equal(report.synthetic.totalSamples,6);assert.equal(report.routeSummary.synthetic.cases,5);
for(const f of bundle.files)assert.equal(createHash('sha256').update(await readFile(join(inputs,f.file))).digest('hex'),f.sha256);
checks.push({case:'SHP+DBF+PRJ+CPG / GeoJSON / CSV → normalized → evaluation → JSON/MD/HTML',pass:true,records:26,sourceHashes:9,syntheticSamples:6,syntheticRouteCases:5,actualLabels:0});
const badManifest=structuredClone(manifest);
const lines=['id,startAt,availableAt,validAt,metric,value,lng,lat,source',
` rain-0 ,${at('09:00')},${at('09:00')},,rain1h,0,128.619,34.886,合成`,
`axis,${at('09:00')},${at('09:00')},,rain1h,0,34.886,128.619,合成`,
`no-time,,${at('09:00')},,rain1h,0,128.619,34.886,合成`,
`no-zone,2026-08-17T09:00:00,${at('09:00')},,rain1h,0,128.619,34.886,合成`,
`past-forecast,${at('09:00')},${at('09:00')},${at('08:00')},forecast1h,0,128.619,34.886,合成`,
`negative,${at('09:00')},${at('09:00')},,rain1h,-3,128.619,34.886,合成`,
`no-source,${at('09:00')},${at('09:00')},,rain1h,0,128.619,34.886,`,
`explicit-missing,${at('11:50')},${at('11:50')},,rain1h,,128.619,34.886,合成`];
await writeFile(join(inputs,'faults.csv'),lines.join('\n'));
const polygon=JSON.parse(await readFile(join(inputs,'flood.geojson'),'utf8')).features[0];
const point={...structuredClone(polygon),geometry:{type:'Point',coordinates:[128.619,34.886]}};point.properties.id='point-not-flood';
const cross=structuredClone(polygon);cross.properties.id='self-cross';cross.geometry.coordinates=[[[128,35],[128.01,35.01],[128,35.01],[128.01,35],[128,35]]];
const depth=structuredClone(polygon);depth.properties.id='negative-depth';depth.properties.depthM=-1;
const date=structuredClone(polygon);date.properties.id='date-only';date.properties.timePrecision='date';date.properties.startAt='2026-08-17';
await writeFile(join(inputs,'faults.geojson'),JSON.stringify({type:'FeatureCollection',features:[point,cross,depth,date]}));
badManifest.layers.push({file:'faults.csv',kind:'observation',crs:'EPSG:4326',defaults} as any,{file:'faults.geojson',kind:'flood',defaults} as any);
await writeFile(join(inputs,'fault-manifest.json'),JSON.stringify(badManifest));
const malformed=await cli('02-quarantine',['--manifest',join(inputs,'fault-manifest.json'),'--experiment',join(inputs,'experiment.json')],2);
const quarantined=JSON.parse(await readFile(join(malformed,'normalized.json'),'utf8'));
assert.equal(quarantined.rejected.length,10);assert.equal(quarantined.records.length,28);assert.equal(quarantined.records.find((r:any)=>r.id==='explicit-missing').value,null);assert.equal(quarantined.records.find((r:any)=>r.id==='date-only').startAt,null);
assert.equal(JSON.parse(await readFile(join(malformed,'run-status.json'),'utf8')).stage,'completed');
checks.push({case:'중복·잘못된 좌표·결측 시각·시간대 없음·역전 예보·음수·누락 출처·점/자기교차 도형 격리',pass:true,rejectedRows:10,acceptedRecords:28,exitCode:2});
const missing=structuredClone(baseManifest);delete missing.layers.at(-1).crs;await writeFile(join(inputs,'missing-crs.json'),JSON.stringify(missing));
const crs=await cli('03-missing-crs',['--manifest',join(inputs,'missing-crs.json')],1);assert.equal(await exists(join(crs,'normalized.json')),false);checks.push({case:'CSV CRS 미지정은 전체 실행 중단·결과 미생성',pass:true});
const future=structuredClone(bundle);future.records.filter((r:any)=>r.kind==='observation').forEach((r:any)=>r.availableAt='2027-01-01T00:00:00Z');await writeFile(join(inputs,'future-release.json'),JSON.stringify(future));
const futureOut=await cli('04-future-release',['--normalized',join(inputs,'future-release.json'),'--experiment',join(inputs,'experiment.json')],0),futureReport=JSON.parse(await readFile(join(futureOut,'report.json'),'utf8'));
assert.ok(futureReport.details.every((r:any)=>r.score===null));checks.push({case:'당시 미수신 미래 자료는 예측 입력에 소급 사용하지 않음',pass:true,abstained:futureReport.synthetic.totalSamples});
const oldActual=JSON.parse(await readFile(resolve('public/data/validation-actual.json'),'utf8'));
const empty={version:'rainpath-evidence-v1',generatedAt:new Date().toISOString(),records:[],files:[],rejected:[],warnings:['확보 실자료의 침수·비침수 정답 및 시각 의미가 확인되지 않아 입력하지 않음. 기존 평가 설정의 준비 상태만 재계산.']};
const actualExperiment={version:1,title:'확보 자료의 실측 정확도 평가 가능성 - 정답 미확보',cutoff:oldActual.cutoff,frozenAt:oldActual.frozenAt,trainEventIds:oldActual.split.train,testEventIds:oldActual.split.test,samples:oldActual.details.map((r:any)=>({eventId:r.eventId,areaId:r.areaId,at:r.at,location:r.location})),routeCases:[],lookbackMinutes:60};
await writeFile(join(inputs,'actual-empty-bundle.json'),JSON.stringify(empty));await writeFile(join(inputs,'actual-experiment.json'),JSON.stringify(actualExperiment));
const actualOut=await cli('05-actual-readiness',['--normalized',join(inputs,'actual-empty-bundle.json'),'--experiment',join(inputs,'actual-experiment.json')],0),actualReport=JSON.parse(await readFile(join(actualOut,'report.json'),'utf8'));
assert.equal(actualReport.actual.labeled,0);assert.equal(actualReport.actual.recall,null);assert.equal(actualReport.actual.falsePositiveRate,null);assert.equal(actualReport.leadTime.actualMedianMinutes,null);assert.equal(actualReport.readiness.certifiedSafety,false);assert.equal(actualReport.synthetic.totalSamples,0);
checks.push({case:'실자료 준비 상태는 정답 0개·정확도/오경보/선행시간 계산 불가로 출력',pass:true,scheduledHistoricalSamples:actualReport.actual.totalSamples,labeled:0});
const result={completedAt:new Date().toISOString(),syntheticFixtures:true,realFloodAccuracyMeasured:false,productionAccessed:false,providerCalls:0,checks,syntheticMetrics:report.synthetic,syntheticLeadTimeMinutes:report.leadTime.syntheticMedianMinutes,syntheticRoutes:report.routeSummary.synthetic,quarantine:quarantined.rejected,actualReadiness:{actual:actualReport.actual,readiness:actualReport.readiness,leadTimeMinutes:actualReport.leadTime.actualMedianMinutes},note:'시험 표본/합성 도형은 기관 자료가 아닙니다. 실행 설정의 과거 시점 수를 실제 정답 수로 세지 않습니다.'};
await writeFile(join(root,'exercise-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({checks:checks.length,passed:checks.filter(x=>x.pass).length,records:bundle.records.length,quarantined:quarantined.rejected.length,actualLabels:0}));
async function exists(path:string){try{await access(path);return true;}catch{return false;}}
