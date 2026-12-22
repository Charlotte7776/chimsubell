import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { OperationsStore } from '../src/server/operationsStore';
import { createOperationsRouter } from '../src/server/operationsRouter';
import { createReportRequest, forgetReceiptRef, lookupReceipt, readReceiptRef, RECEIPT_STORAGE_KEY, saveReceiptRef, sendReport } from '../src/domain/reportClient';

const identity = () => ({ requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex') });
const body = (now:number) => ({...identity(),type:'침수',lat:34.88,lng:128.62,observedAt:new Date(now-1000).toISOString(),description:'격리 합성 시험 제보 원문',consent:true});
async function fixture(fn:(f:{store:OperationsStore;path:string;now:number;setClock:(at:number)=>void;base:string;headers:Record<string,string>})=>Promise<void>) {
  const dir=await mkdtemp(join(tmpdir(),'rainpath-receipts-')),path=join(dir,'ops.json'),now=Date.now();let clock=now;
  const store=new OperationsStore(path,()=>clock),app=express();app.use(express.json({limit:'100kb'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api',createOperationsRouter(store,{publicOrigin:base,operatorToken:randomBytes(32).toString('hex')}));
  try {await fn({store,path,now,setClock:at=>{clock=at},base,headers:{Origin:base,'Content-Type':'application/json','X-RainPath-Action':'1'}});}
  finally {server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));await rm(dir,{recursive:true,force:true});}
}
test('receipt: twelve simultaneous retries create exactly one durable record and revision',()=>fixture(async f=>{
  const input=body(f.now),results=await Promise.all(Array.from({length:12},()=>f.store.submitOnce(input)));
  assert.equal(new Set(results.map(r=>r.id)).size,1);assert.equal(results.filter(r=>!r.replayed).length,1);
  const disk=JSON.parse(await readFile(f.path,'utf8'));assert.equal(disk.reports.length,1);assert.equal(disk.revision,1);
  assert.ok(!JSON.stringify(disk).includes(input.receiptToken));
}));
test('receipt: lost response can be recovered by lookup and identical retry after restart without writes',()=>fixture(async f=>{
  const input=body(f.now),first=await f.store.submitOnce(input),before=await readFile(f.path,'utf8');
  const restarted=new OperationsStore(f.path,()=>f.now);
  assert.equal((await restarted.findReceipt(input)).id,first.id);
  assert.equal((await restarted.submitOnce({...input,state:'approved',role:'operator'})).id,first.id);
  assert.equal(await readFile(f.path,'utf8'),before);
}));
test('receipt: same identity with changed payload is a conflict, never a second submission',()=>fixture(async f=>{
  const input=body(f.now);await f.store.submitOnce(input);
  await assert.rejects(f.store.submitOnce({...input,description:'내용을 바꾼 격리 합성 시험 제보'}),{status:409,code:'submission_conflict'});
  assert.equal((await f.store.operatorSnapshot()).reports.length,1);
}));
test('receipt: wrong secret and nonexistent request have the same opaque lookup error',()=>fixture(async f=>{
  const input=body(f.now);await f.store.submitOnce(input);
  for(const credentials of [{...input,receiptToken:identity().receiptToken},identity()])
    await assert.rejects(f.store.findReceipt(credentials),{status:404,code:'receipt_not_found'});
  await assert.rejects(f.store.submitOnce({...input,receiptToken:identity().receiptToken}),{status:404,code:'receipt_not_found'});
}));
test('receipt: original expired request replays as expired without extending its life',()=>fixture(async f=>{
  const input=body(f.now),first=await f.store.submitOnce(input),before=await readFile(f.path,'utf8');
  f.setClock(Date.parse(first.expiresAt));
  const replay=await f.store.submitOnce(input);assert.equal(replay.state,'expired');assert.equal(replay.expiresAt,first.expiresAt);
  assert.equal((await f.store.findReceipt(input)).state,'expired');assert.equal(await readFile(f.path,'utf8'),before);
}));
for(const state of ['approved','rejected','withdrawn'] as const)
  test(`receipt: owner can read ${state} without getting private text, coordinates or review source`,()=>fixture(async f=>{
    const input=body(f.now),first=await f.store.submitOnce(input);
    await f.store.review(first.id,{state,summary:'격리 검토 요약',source:'격리 시험 비공개 검토 근거'});
    const receipt=await f.store.findReceipt(input);assert.equal(receipt.state,state);
    assert.deepEqual(Object.keys(receipt).sort(),['expiresAt','id','receivedAt','reviewedAt','state']);
    const snapshots=JSON.stringify([await f.store.operatorSnapshot(),await f.store.publicSnapshot()]);
    assert.ok(!snapshots.includes(input.receiptToken));assert.ok(!snapshots.includes('tokenHash'));assert.ok(!snapshots.includes('payloadHash'));
  }));
test('receipt: seven-day retention also bounds private lookup and original replay',()=>fixture(async f=>{
  const input=body(f.now);await f.store.submitOnce(input);f.setClock(f.now+7*86400000);
  await assert.rejects(f.store.findReceipt(input),{status:404});await assert.rejects(f.store.submitOnce(input),/2시간/);
}));
test('receipt: legacy records remain readable but public HTTP rejects unkeyed submissions',()=>fixture(async f=>{
  const input=body(f.now);delete (input as any).requestId;delete (input as any).receiptToken;
  await f.store.submit(input);assert.equal((await f.store.operatorSnapshot()).reports.length,1);
  const response=await fetch(f.base+'/api/reports',{method:'POST',headers:f.headers,body:JSON.stringify(input)});
  assert.equal(response.status,400);assert.equal((await response.json()).code,'receipt_credentials_required');
  assert.equal((await f.store.operatorSnapshot()).reports.length,1);
}));
test('receipt: corrupt or duplicate persisted request identities fail closed',()=>fixture(async f=>{
  const input=body(f.now);await f.store.submitOnce(input);const state=JSON.parse(await readFile(f.path,'utf8'));
  state.reports.push({...state.reports[0],id:'different-fixture-id'});await writeFile(f.path,JSON.stringify(state));
  await assert.rejects(f.store.findReceipt(input),/저장소/);
}));
test('receipt API: initial 201, replay 200, lookup POST is private/no-store and readonly',()=>fixture(async f=>{
  const input=body(f.now),post=(path:string,data:unknown,headers=f.headers)=>fetch(f.base+path,{method:'POST',headers,body:JSON.stringify(data)});
  const first=await post('/api/reports',input);assert.equal(first.status,201);const accepted=await first.json();
  const replay=await post('/api/reports',input);assert.equal(replay.status,200);assert.equal((await replay.json()).id,accepted.id);
  const before=await readFile(f.path,'utf8'),lookup=await post('/api/reports/receipt',input);
  assert.equal(lookup.status,200);assert.equal(lookup.headers.get('cache-control'),'no-store');
  const text=await lookup.text();assert.ok(!text.includes(input.receiptToken));assert.ok(!text.includes(input.description));assert.ok(!text.includes('lat'));
  assert.equal(await readFile(f.path,'utf8'),before);
  assert.equal((await fetch(f.base+'/api/reports/receipt')).status,404);
  assert.equal((await post('/api/reports/receipt',input,{...f.headers,Origin:'https://other.invalid'})).status,403);
  assert.equal((await post('/api/reports/receipt',input,{...f.headers,'X-RainPath-Action':''})).status,403);
}));
test('receipt API: query throttling and invalid secrets do not reveal the token',()=>fixture(async f=>{
  const input=body(f.now);await f.store.submitOnce(input);
  for(let i=0;i<10;i++){
    const response=await fetch(f.base+'/api/reports/receipt',{method:'POST',headers:f.headers,body:JSON.stringify({...input,receiptToken:identity().receiptToken})});
    assert.equal(response.status,404);assert.ok(!(await response.text()).includes(input.receiptToken));
  }
  const limited=await fetch(f.base+'/api/reports/receipt',{method:'POST',headers:f.headers,body:JSON.stringify(input)});
  assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');
}));
const memoryStorage=()=>{const data=new Map<string,string>();return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},removeItem:(k:string)=>{data.delete(k)}};};
test('receipt client: reload credentials contain no report text/location; forgetting is local only',()=>{
  const storage=memoryStorage(),ref=createReportRequest();saveReceiptRef(storage,{...ref,...{lat:34.88,description:'must not persist'}});
  assert.deepEqual(readReceiptRef(storage),ref);assert.deepEqual(Object.keys(JSON.parse(storage.getItem(RECEIPT_STORAGE_KEY)!)).sort(),['createdAt','receiptToken','requestId']);
  forgetReceiptRef(storage);assert.equal(readReceiptRef(storage),null);
});
test('receipt client: expired/malformed/future references are discarded and unavailable storage fails visibly',()=>{
  const now=Date.now(),storage=memoryStorage(),ref=createReportRequest(undefined,now);saveReceiptRef(storage,ref,now);
  assert.equal(readReceiptRef(storage,now+7*86400000),null);
  for(const raw of ['{','{}',JSON.stringify({...ref,createdAt:new Date(now+60000).toISOString()})]){storage.setItem(RECEIPT_STORAGE_KEY,raw);assert.equal(readReceiptRef(storage,now),null);}
  assert.throws(()=>saveReceiptRef({...storage,setItem:()=>{throw new Error('storage blocked')}},ref,now),/storage blocked/);
  assert.throws(()=>createReportRequest({} as Crypto),/안전한 접수/);
});
test('receipt client: retries reuse identity; lookup secret stays out of URL and response view',async()=>{
  const ref=createReportRequest(),input=body(Date.now()),requests:{url:string;init:RequestInit}[]=[];
  const fetcher=(async(url,init)=>{requests.push({url:String(url),init:init!});return new Response(JSON.stringify({id:'fixture',state:'pending',receivedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),receiptToken:ref.receiptToken,lat:34.88}),{status:200,headers:{'Content-Type':'application/json'}})}) as typeof fetch;
  await sendReport(input,ref,fetcher);await sendReport(input,ref,fetcher);const view=await lookupReceipt(ref,fetcher);
  assert.equal(JSON.parse(requests[0].init.body as string).requestId,JSON.parse(requests[1].init.body as string).requestId);
  assert.equal(requests[2].url,'/api/reports/receipt');assert.equal(requests[2].init.method,'POST');assert.equal(requests[2].init.cache,'no-store');
  assert.ok(!JSON.stringify(requests.map(r=>r.url)).includes(ref.receiptToken));assert.ok(!JSON.stringify(view).includes(ref.receiptToken));assert.equal((view as any).lat,undefined);
});
test('receipt client: non-JSON, malformed success and transport failure never turn into a success or retry',async()=>{
  const ref=createReportRequest();
  for(const fake of [()=>new Response('<html>error</html>'),()=>new Response('{}'),()=>{throw new Error('connection lost')}]){
    let calls=0;const fetcher=(async()=>{calls++;return fake()}) as typeof fetch;
    await assert.rejects(lookupReceipt(ref,fetcher));assert.equal(calls,1);
  }
});
