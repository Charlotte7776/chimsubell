import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {OperationsStore} from '../src/server/operationsStore';
import {ReportMediaStore,decodeReportMedia} from '../src/server/reportMediaStore';
import {createOperationsRouter} from '../src/server/operationsRouter';
import {REPORT_MEDIA} from '../src/domain/reportMedia';
import {sendReport} from '../src/domain/reportClient';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR1sAAAAASUVORK5CYII=','base64');
const upload={mime:'image/png',data:png.toString('base64')};
const body=(now=Date.now())=>({type:'침수',lat:35.82,lng:127.14,description:'합성 첨부 시험용 설명입니다',observedAt:new Date(now-1000).toISOString(),consent:true,requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex'),attachments:[upload]});
test('media rejects spoofed type, invalid encoding, duplicate, count and byte limits',()=>{
 assert.equal(decodeReportMedia([upload])[0].meta.bytes,png.length);
 for(const bad of [[{...upload,mime:'image/svg+xml'}],[{...upload,data:Buffer.from('<html>error</html>').toString('base64')}],[{...upload,data:upload.data.slice(0,-1)}],[upload,upload],Array(4).fill(upload)])assert.throws(()=>decodeReportMedia(bad));
 assert.throws(()=>decodeReportMedia([{...upload,data:Buffer.alloc(REPORT_MEDIA.fileBytes+1).toString('base64')}]));
 const a=Buffer.alloc(5*1024*1024);png.copy(a);const b=Buffer.from(a);b[b.length-1]=1;
 assert.throws(()=>decodeReportMedia([{...upload,data:a.toString('base64')},{...upload,data:b.toString('base64')}]));
 const mp4=Buffer.from([0,0,0,24,102,116,121,112,105,115,111,109,0,0,0,0]);
 assert.equal(decodeReportMedia([{mime:'video/mp4',data:mp4.toString('base64')}])[0].meta.mime,'video/mp4');
});
test('media persists privately, receipt retry is idempotent, conflicts fail and retention deletes bytes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rainpath-media-'));let now=Date.now();const store=new OperationsStore(join(dir,'state.json'),()=>now),media=new ReportMediaStore(store),input=body(now);
 try{
  const receipt=await media.submit(input),snapshot=await store.operatorSnapshot(),meta=snapshot.reports[0].attachments![0];
  assert.equal(snapshot.reports.length,1);assert.deepEqual((await media.read(receipt.id,meta.id))!.data,png);
  assert.equal((await media.submit(input)).replayed,true);assert.equal((await store.operatorSnapshot()).reports.length,1);
  assert.equal(await media.read('other-report',meta.id),null);
  assert.ok(!JSON.stringify(await store.publicSnapshot()).includes(meta.id));
  const disk=await readFile(join(dir,'state.json'),'utf8');assert.ok(!disk.includes(upload.data));assert.ok(!disk.includes(input.receiptToken));
  await assert.rejects(()=>media.submit({...input,attachments:[]}),e=>(e as any).status===409);
  assert.equal((await new OperationsStore(join(dir,'state.json'),()=>now).operatorSnapshot()).reports.length,1);
  now+=8*86400000;assert.equal(await media.read(receipt.id,meta.id),null);await media.purgeRetainedRecords();assert.deepEqual(await readdir(store.mediaDirectory()),[]);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('invalid report, disk-full budget and corrupt binary never return an accepted report',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rainpath-media-fail-')),store=new OperationsStore(join(dir,'state.json')),media=new ReportMediaStore(store);
 try{
  await assert.rejects(()=>media.submit({...body(),consent:false}));assert.equal((await store.operatorSnapshot()).reports.length,0);assert.deepEqual(await readdir(store.mediaDirectory()),[]);
  await assert.rejects(()=>new ReportMediaStore(store,1).submit(body()));assert.equal((await store.operatorSnapshot()).reports.length,0);
  const r=await media.submit(body()),meta=(await store.operatorSnapshot()).reports[0].attachments![0];await writeFile(join(store.mediaDirectory(),meta.id),'damaged');await assert.rejects(()=>media.read(r.id,meta.id));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('v2 HTTP accepts bounded media with auth-only retrieval and shares legacy intake throttle',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rainpath-media-http-')),app=express(),secret=randomBytes(32).toString('hex'),store=new OperationsStore(join(dir,'state.json'));
 const small=express.json({limit:'100kb'});app.use((req,res,next)=>req.path.toLowerCase().replace(/\/+$/,'')==='/api/reports/v2'?next():small(req,res,next));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
 app.use('/api',createOperationsRouter(store,{operatorToken:secret,publicOrigin:base}));
 const headers={'Content-Type':'application/json',Origin:base,'X-RainPath-Action':'1'},post=(path:string,value:any,h=headers)=>fetch(base+path,{method:'POST',headers:h,body:JSON.stringify(value)});
 try{
  assert.equal((await post('/api/reports/v2',body(),{...headers,Origin:'https://invalid.example'})).status,403);
  const large=Buffer.alloc(200000);png.copy(large);
  const input={...body(),attachments:[{...upload,data:large.toString('base64')}]},response=await post('/api/REPORTS/V2/',input);assert.equal(response.status,201);const receipt=await response.json();
  const meta=(await store.operatorSnapshot()).reports[0].attachments![0],path=`/api/operator/reports/${receipt.id}/media/${meta.id}`;
  assert.equal((await fetch(base+path)).status,401);
  const received=await fetch(base+path,{headers:{Authorization:'Bearer '+secret}});assert.equal(received.status,200);assert.equal(received.headers.get('content-type'),'image/png');assert.equal(received.headers.get('x-content-type-options'),'nosniff');assert.equal(received.headers.get('cache-control'),'no-store');assert.equal((await received.arrayBuffer()).byteLength,large.length);
  assert.equal((await post('/api/reports/v1',body())).status,400);
  assert.equal((await post('/api/reports/v2',body())).status,429);
  assert.equal((await store.operatorSnapshot()).reports.length,1);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(dir,{recursive:true,force:true});}
});
test('media client requires v2 and never falls back to text intake',async()=>{
 const input=body(),paths:string[]=[];
 const fetcher=(async(path:string)=>{paths.push(path);return new Response(JSON.stringify({message:'missing'}),{status:404,headers:{'Content-Type':'application/json'}});}) as typeof fetch;
 await assert.rejects(()=>sendReport(input as any,{requestId:input.requestId,receiptToken:input.receiptToken,createdAt:new Date().toISOString()},fetcher),/버전이 일치하지/);assert.deepEqual(paths,['/api/reports/v2']);
});
