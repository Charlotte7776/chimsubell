import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {assertBundle,evaluateExperiment,reportMarkdown} from '../src/validation/evaluation';
import {ingestManifest,normalizeFeature,type Layer} from '../scripts/lib/ingestion';
const demo=JSON.parse(await readFile(new URL('../public/data/validation-demo.json',import.meta.url),'utf8'));
const copy=()=>structuredClone(demo.bundle);
for(const [label,mutate] of [
 ['point closure',(b:any)=>{const r=b.records.find((r:any)=>r.kind==='closure');r.geometry={type:'Point',coordinates:[128.619,34.886]};}],
 ['missing forecast validAt',(b:any)=>{b.records.find((r:any)=>r.metric==='forecast1h').validAt=null;}],
 ['forecast before issue',(b:any)=>{const r=b.records.find((r:any)=>r.metric==='forecast1h');r.validAt=new Date(Date.parse(r.startAt)-60000).toISOString();}],
 ['negative depth',(b:any)=>{b.records.find((r:any)=>r.kind==='flood').depthM=-1;}],
 ['blank metadata',(b:any)=>{b.records[0].source='   ';}],
 ['non-string identifier',(b:any)=>{b.records[0].id=42;}],
] as const)test(`normalized input enforces raw intake rules: ${label}`,()=>{const b=copy();mutate(b);assert.throws(()=>assertBundle(b));});

test('normalization canonicalizes surrounding identifier whitespace before deduplication',async()=>{
 const {dir,layer}=await fixture();
 await writeFile(join(dir,'rows.geojson'),JSON.stringify({type:'FeatureCollection',features:[feature(' id-1 '),feature('id-1')]}));
 await writeFile(join(dir,'manifest.json'),JSON.stringify({version:1,layers:[{...layer,file:'rows.geojson'}]}));
 const b=await ingestManifest(join(dir,'manifest.json'));assert.equal(b.records.length,1);assert.equal(b.rejected.length,1);assert.equal(b.records[0].id,'id-1');
});
test('non-Feature objects cannot enter a GeoJSON collection',async()=>{const {layer}=await fixture();assert.throws(()=>normalizeFeature({...feature('x'),type:'not-a-feature'} as any,layer,'EPSG:4326'));});
test('forecast with no future validity cannot enter raw intake',async()=>{const {layer}=await fixture();const r=feature('x');r.properties.metric='forecast1h';r.properties.validAt='2026-08-17T08:00:00+09:00';assert.throws(()=>normalizeFeature(r as any,layer,'EPSG:4326'));});

async function fixture(){await mkdir(resolve('tmp'),{recursive:true});const dir=await mkdtemp(resolve('tmp/pipeline-quality-'));const layer:Layer={file:'rows.geojson',kind:'observation',crs:'EPSG:4326',defaults:{eventId:'synthetic-quality',areaId:'a',region:'geoje',source:'합성 파이프라인 시험',license:'시험용',verified:true,synthetic:true,timePrecision:'exact'}};return {dir,layer};}
function feature(id:string){return {type:'Feature',geometry:{type:'Point',coordinates:[128.619,34.886]},properties:{id,metric:'rain1h',value:0,startAt:'2026-08-17T09:00:00+09:00',availableAt:'2026-08-17T09:00:00+09:00',validAt:null}};}
async function cli(args:string[]){return new Promise<{code:number;log:string}>((done,reject)=>{let log='';const child=spawn(process.execPath,['--import','tsx','scripts/validate-data.ts',...args],{cwd:process.cwd(),windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);child.on('error',reject);child.on('exit',code=>done({code:code??-1,log}));});}
async function exists(path:string){try{await access(path);return true;}catch{return false;}}
test('CLI refuses an existing output folder without adding new files to old results',async()=>{
 const {dir}=await fixture(),out=join(dir,'old-run');await mkdir(out);await writeFile(join(out,'report.json'),'DO NOT REPLACE');
 const r=await cli(['--manifest','tests/fixtures/validation/manifest.json','--experiment','tests/fixtures/validation/experiment.json','--out',out]);
 assert.notEqual(r.code,0);assert.equal(await readFile(join(out,'report.json'),'utf8'),'DO NOT REPLACE');assert.equal(await exists(join(out,'normalized.json')),false);
});
test('invalid experiment never leaves a normalized file beside a failed report',async()=>{
 const {dir}=await fixture(),out=join(dir,'invalid-run'),experiment=join(dir,'experiment.json');
 await writeFile(experiment,JSON.stringify({...demo.experiment,cutoff:1000}));
 const r=await cli(['--manifest','tests/fixtures/validation/manifest.json','--experiment',experiment,'--out',out]);
 assert.notEqual(r.code,0);assert.equal(await exists(join(out,'normalized.json')),false);
});
test('CLI successful run includes an explicit completion marker and separate actual/synthetic results',async()=>{
 const {dir}=await fixture(),out=join(dir,'ok-run');const r=await cli(['--manifest','tests/fixtures/validation/manifest.json','--experiment','tests/fixtures/validation/experiment.json','--out',out]);
 assert.equal(r.code,0,r.log);const status=JSON.parse(await readFile(join(out,'run-status.json'),'utf8'));assert.equal(status.stage,'completed');
 const report=JSON.parse(await readFile(join(out,'report.json'),'utf8'));assert.equal(report.actual.labeled,0);assert.equal(report.actual.recall,null);assert.ok(report.synthetic.labeled>0);assert.equal(report.readiness.certifiedSafety,false);
 const text=await readFile(join(out,'report.md'),'utf8');assert.match(text,/실제 정확도 아님/);assert.match(text,/계산 불가/);
});
test('unknown flood truth stays unknown and no-report never becomes dry truth',()=>{const b=copy();b.records=b.records.filter((r:any)=>!['flood','dry'].includes(r.kind));const report=evaluateExperiment(b,demo.experiment);assert.equal(report.synthetic.labeled,0);assert.equal(report.synthetic.falsePositiveRate,null);assert.match(reportMarkdown(report),/무제보는 비침수가 아닙니다/);});

test('CLI receipt binds the parsed manifest, evaluation setup and normalized output without host paths',async()=>{
 const {dir}=await fixture(),out=join(dir,'receipt-run');const r=await cli(['--manifest','tests/fixtures/validation/manifest.json','--experiment','tests/fixtures/validation/experiment.json','--out',out]);assert.equal(r.code,0,r.log);
 const receiptText=await readFile(join(out,'intake-receipt.json'),'utf8'),receipt=JSON.parse(receiptText),status=JSON.parse(await readFile(join(out,'run-status.json'),'utf8'));
 const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
 assert.equal(receipt.input.sha256,sha(await readFile('tests/fixtures/validation/manifest.json')));assert.equal(receipt.experiment.sha256,sha(await readFile('tests/fixtures/validation/experiment.json')));assert.equal(receipt.normalizedSha256,sha(await readFile(join(out,'normalized.json'))));assert.equal(status.intakeReceiptSha256,sha(receiptText));
 assert.equal(receipt.declarations.actual,0);assert.ok(receipt.declarations.synthetic>0);assert.doesNotMatch(receiptText,/C:\\\\Users|\/home\/|\/Users\//);assert.match(receipt.notice,/정확성 인증이 아닙니다/);
});
for(const extra of [['--normalized','public/data/validation-demo.json'],['--unknown','x'],['--manifest','other.json']])test(`CLI refuses ambiguous/unknown/duplicate options ${extra[0]} without output`,async()=>{
 const {dir}=await fixture(),out=join(dir,'bad-options');const r=await cli(['--manifest','tests/fixtures/validation/manifest.json',...extra,'--out',out]);assert.notEqual(r.code,0);assert.equal(await exists(out),false);
});
test('quarantined rows keep exit2 and an explicit review-required intake receipt',async()=>{
 const {dir,layer}=await fixture(),out=join(dir,'quarantine-receipt'),good=feature('good'),bad=feature('bad');(bad.properties as any).value=-1;
 await writeFile(join(dir,'rows.geojson'),JSON.stringify({type:'FeatureCollection',features:[good,bad]}));await writeFile(join(dir,'manifest.json'),JSON.stringify({version:1,layers:[{...layer,file:'rows.geojson'}]}));
 const r=await cli(['--manifest',join(dir,'manifest.json'),'--out',out]);assert.equal(r.code,2,r.log);
 const receipt=JSON.parse(await readFile(join(out,'intake-receipt.json'),'utf8')),status=JSON.parse(await readFile(join(out,'run-status.json'),'utf8'));assert.equal(receipt.gate,'quarantine-review-required');assert.equal(receipt.acceptedRecords,1);assert.equal(receipt.rejectedRows,1);assert.equal(status.resultsWithQuarantine,true);assert.equal(status.evaluated,false);
});
