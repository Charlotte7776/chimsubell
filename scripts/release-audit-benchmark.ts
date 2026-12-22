// Local synthetic workload only. No dotenv, server.ts or external provider connection.
import {performance} from 'node:perf_hooks';
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {LiveHub,type SourceReaders} from '../src/server/liveHub';
import {LIVE_SOURCES,emptySnapshot} from '../src/domain/liveReception';
import {ingestManifest} from './lib/ingestion';
import {evaluateExperiment} from '../src/validation/evaluation';

const out=resolve(process.argv[2]??'tmp/benchmark-result.json');await mkdir(resolve('tmp'),{recursive:true});
const point={lat:34.88,lng:128.62},at=new Date().toISOString(),data=emptySnapshot({...point,address:'합성 성능 시험'}),counts=Object.fromEntries(LIVE_SOURCES.map(s=>[s,0]));
data.weather={ok:true,observedAt:at,currentRainfall:0};
let finishRiver!:(v:typeof data.river)=>void;const slowRiver=new Promise<typeof data.river>(r=>finishRiver=r);
const readers=Object.fromEntries(LIVE_SOURCES.map(source=>[source,async()=>{counts[source]++;return source==='river'?slowRiver:data[source];}])) as unknown as SourceReaders;
const hub=new LiveHub(readers,()=>({ok:false,message:'합성 실패'}));
const start=performance.now();let earlyWeather=0,earlyFacilities=0;
const subscriptions=Array.from({length:50},()=>hub.subscribe(point,e=>{if(e.type==='source'&&e.source==='weather')earlyWeather++;if(e.type==='source'&&e.source==='shelters')earlyFacilities++;}));
await new Promise<void>(r=>setImmediate(r));const firstPartialMs=performance.now()-start;assert.equal(earlyWeather,50);assert.equal(earlyFacilities,50);
finishRiver(data.river);await Promise.all(subscriptions.map(s=>s.completion));subscriptions.forEach(s=>s.unsubscribe());
const cacheStart=performance.now();for(let i=0;i<1000;i++)await hub.subscribe(point,()=>{}).completion;const cacheReadsMs=performance.now()-cacheStart;
assert.ok(Object.values(counts).every(n=>n===1));
const dir=await mkdtemp(resolve('tmp/intake-benchmark-')),features=Array.from({length:10000},(_,i)=>({type:'Feature',geometry:{type:'Point',coordinates:[128.619,34.886]},properties:{id:'synthetic-'+i,metric:'rain1h',value:0,startAt:'2026-08-17T09:00:00+09:00',availableAt:'2026-08-17T09:00:00+09:00'}}));
const text=JSON.stringify({type:'FeatureCollection',features});await writeFile(join(dir,'points.geojson'),text);await writeFile(join(dir,'manifest.json'),JSON.stringify({version:1,layers:[{file:'points.geojson',kind:'observation',crs:'EPSG:4326',defaults:{eventId:'synthetic-benchmark',areaId:'a',region:'geoje',source:'자체 합성 시험',license:'시험용',verified:true,synthetic:true,timePrecision:'exact'}}]}));
const intakeStart=performance.now(),bundle=await ingestManifest(join(dir,'manifest.json')),intakeMs=performance.now()-intakeStart;assert.equal(bundle.records.length,10000);assert.equal(bundle.rejected.length,0);
const demo=JSON.parse(await readFile('public/data/validation-demo.json','utf8')),evaluationStart=performance.now(),report=evaluateExperiment(demo.bundle,demo.experiment),evaluationMs=performance.now()-evaluationStart;assert.equal(report.actual.labeled,0);assert.ok(report.synthetic.labeled>0);
const result={at:new Date().toISOString(),synthetic:true,productionConnected:false,externalProviderCalls:0,actualGpsRequests:0,sharedFeed:{simultaneousReaders:50,earlyWeather,earlyFacilities,firstPartialMs:Number(firstPartialMs.toFixed(2)),cacheReads:1000,cacheReadsMs:Number(cacheReadsMs.toFixed(2)),readerInvocations:counts},intake:{format:'GeoJSON',records:10000,bytes:Buffer.byteLength(text),elapsedMs:Number(intakeMs.toFixed(2)),rejected:0},evaluation:{records:demo.bundle.records.length,samples:demo.experiment.samples.length,elapsedMs:Number(evaluationMs.toFixed(2)),actualLabeled:report.actual.labeled,syntheticLabeled:report.synthetic.labeled},limitations:['Local machine synthetic timings only; not mobile, NHN production load, provider latency or service SLA','No longitudinal collector, runtime deployment or provider API calls were started']};
await mkdir(resolve(out,'..'),{recursive:true});await writeFile(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
