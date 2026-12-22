import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,symlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fetchServiceStatus} from '../src/services/api';
import {ingestManifest} from '../scripts/lib/ingestion';
import {intakeLimits} from '../scripts/lib/intakeFiles';

for(const value of [null,5,{message:{private:'not a public message'}}])test(`non-object error payload ${JSON.stringify(value)} returns a useful safe error`,async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(JSON.stringify(value),{status:503,headers:{'Content-Type':'application/json'}});
 try{await assert.rejects(fetchServiceStatus(),/^Error: 데이터 요청에 실패했습니다\.$/);}finally{globalThis.fetch=original;}
});
const defaults={eventId:'synthetic-audit',areaId:'test',region:'geoje',source:'합성 수용 보안 시험',license:'자체 합성 시험',verified:true,synthetic:true,timePrecision:'exact'};
const feature=(id:string)=>({type:'Feature',geometry:{type:'Point',coordinates:[128.619,34.886]},properties:{id,metric:'rain1h',value:1,startAt:'2026-08-17T09:00:00+09:00',availableAt:'2026-08-17T09:00:00+09:00'}});
async function fixture(){await mkdir(resolve('tmp'),{recursive:true});const parent=await mkdtemp(resolve('tmp/release-intake-')),dir=join(parent,'bundle');await mkdir(dir);return {parent,dir};}
async function manifest(dir:string,layers:object[]){const p=join(dir,'manifest.json');await writeFile(p,JSON.stringify({version:1,layers}));return p;}
const layer=(file:string)=>({file,kind:'observation',crs:'EPSG:4326',defaults});

test('manifest cannot read outside its received bundle directory',async()=>{
 const {dir,parent}=await fixture();await writeFile(join(parent,'outside.geojson'),JSON.stringify({type:'FeatureCollection',features:[feature('x')]}));
 await assert.rejects(ingestManifest(await manifest(dir,[layer('../outside.geojson')])),/자료 묶음 폴더/);
});
test('all SHP sidecars are size checked before the shapefile decoder runs',async()=>{
 const {dir}=await fixture();await writeFile(join(dir,'f.shp'),Buffer.alloc(1));await writeFile(join(dir,'f.dbf'),Buffer.alloc(40));
 await assert.rejects((ingestManifest as any)(await manifest(dir,[{...layer('f.shp'),encoding:'utf-8'}]),{maxFileBytes:32}),/크기 제한/);
});
test('aggregate input byte allowance is enforced, not only each individual file',async()=>{
 const {dir}=await fixture(),data=JSON.stringify({type:'FeatureCollection',features:[feature('x')]});await writeFile(join(dir,'a.geojson'),data);await writeFile(join(dir,'b.geojson'),data);
 await assert.rejects((ingestManifest as any)(await manifest(dir,[layer('a.geojson'),layer('b.geojson')]),{maxTotalBytes:Buffer.byteLength(data)+20}),/전체 입력 크기/);
});
test('layer and row caps bound parsing work and never silently drop excess rows',async()=>{
 const {dir}=await fixture();await writeFile(join(dir,'a.geojson'),JSON.stringify({type:'FeatureCollection',features:[feature('a'),feature('b'),feature('c')]}));
 await assert.rejects((ingestManifest as any)(await manifest(dir,[layer('a.geojson')]),{maxRecords:2}),/레코드 제한/);
 await assert.rejects((ingestManifest as any)(await manifest(dir,[layer('a.geojson'),layer('a.geojson')]),{maxLayers:1}),/레이어 제한/);
});
test('duplicate CSV headers cannot silently choose one of two observation values',async()=>{
 const {dir}=await fixture();await writeFile(join(dir,'a.csv'),'id,metric,value,value,lng,lat,startAt,availableAt\nx,rain1h,1,99,128.619,34.886,2026-08-17T09:00:00+09:00,2026-08-17T09:00:00+09:00');
 await assert.rejects(ingestManifest(await manifest(dir,[layer('a.csv')])),/중복.*열/);
});
test('a valid received bundle remains immutable and uses hashes of the bytes actually parsed',async()=>{
 const {dir}=await fixture(),data=JSON.stringify({type:'FeatureCollection',features:[feature('x')]});await writeFile(join(dir,'a.geojson'),data);
 const result=await ingestManifest(await manifest(dir,[layer('a.geojson')]));assert.equal(result.records.length,1);assert.equal(result.records[0].synthetic,true);assert.equal(await readFile(join(dir,'a.geojson'),'utf8'),data);assert.equal(result.files.length,1);assert.match(result.files[0].sha256,/^[a-f0-9]{64}$/);
});
test('a directory link cannot bypass the input-bundle boundary',async()=>{
 const {dir,parent}=await fixture(),outside=join(parent,'outside');await mkdir(outside);await writeFile(join(outside,'a.geojson'),JSON.stringify({type:'FeatureCollection',features:[feature('x')]}));await symlink(outside,join(dir,'linked'),'junction');
 await assert.rejects(ingestManifest(await manifest(dir,[layer('linked/a.geojson')])),/자료 묶음 폴더 밖/);
});
test('absolute and cross-platform absolute layer paths are refused',async()=>{
 const {dir}=await fixture();for(const file of ['C:/private/source.geojson','/private/source.geojson','\\\\server\\share\\source.geojson'])await assert.rejects(ingestManifest(await manifest(dir,[layer(file)])),/상대 파일 경로/);
});
test('test overrides cannot disable or increase the intake safety caps',()=>{
 for(const value of [-1,0,Infinity,NaN,100*1024*1024+1])assert.throws(()=>intakeLimits({maxFileBytes:value}),/제한/);
});
test('distinct files with the same basename retain unambiguous relative provenance',async()=>{
 const {dir}=await fixture();for(const folder of ['a','b']){await mkdir(join(dir,folder));await writeFile(join(dir,folder,'data.geojson'),JSON.stringify({type:'FeatureCollection',features:[feature(folder)]}));}
 const result=await ingestManifest(await manifest(dir,[layer('a/data.geojson'),layer('b/data.geojson')]));assert.deepEqual(result.files.map(f=>f.file),['a/data.geojson','b/data.geojson']);assert.equal(result.records.length,2);assert.match(result.intake!.manifestSha256,/^[a-f0-9]{64}$/);
});
test('oversized manifest is rejected before JSON parsing',async()=>{
 const {dir}=await fixture(),path=join(dir,'manifest.json');await writeFile(path,' '.repeat(1024*1024+1));await assert.rejects(ingestManifest(path),/크기 제한/);
});
test('intake UI has pressed states, a live completion notice and keyboard-scrollable result tables',async()=>{
 const source=await readFile('src/validation/ValidationWorkspace.tsx','utf8'),css=await readFile('src/validation/intake-a11y.css','utf8');
 assert.match(source,/aria-pressed=\{mode==='actual'\}/);assert.match(source,/role="status" aria-live="polite"/);assert.match(source,/role="region" aria-label="사건별 검증 표, 좌우 이동 가능" tabIndex=\{0\}/);assert.match(source,/<caption>/);assert.match(source,/scope="col"/);assert.match(source,/scope="row"/);
 assert.match(css,/min-width:0/);assert.match(css,/min-height:44px/);assert.match(css,/focus-visible/);
});
