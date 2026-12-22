import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {sendReport,createReportRequest,REPORT_SUBMISSION_PATH} from '../src/domain/reportClient';
import {OperationsStore} from '../src/server/operationsStore';
import {createOperationsRouter} from '../src/server/operationsRouter';
const input=()=>({type:'침수',description:'격리된 배포 호환성 시험입니다',observedAt:new Date(Date.now()-1000).toISOString(),lat:34.88,lng:128.62,consent:true});
async function fixture(fn:(f:{store:OperationsStore;base:string;headers:Record<string,string>})=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'rainpath-deploy-compat-')),store=new OperationsStore(join(dir,'store.json')),app=express();app.use(express.json());
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`,headers={Origin:base,'Content-Type':'application/json','X-RainPath-Action':'1'};
  app.use('/api',createOperationsRouter(store,{publicOrigin:base,operatorToken:randomBytes(32).toString('hex')}));
  try{await fn({store,base,headers});}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(dir,{recursive:true,force:true});}
}
test('deployment: new citizen client never falls back to the unsafe legacy intake path after rollback',async()=>{
  const app=express();app.use(express.json());let legacyWrites=0,requests=0;app.use((_q,_r,next)=>{requests++;next();});
  app.post('/api/reports',(_q,r)=>{legacyWrites++;r.status(201).json({id:'legacy',state:'pending'});});app.use((_q,r)=>r.status(404).json({ok:false}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
  const fetcher=((url,init)=>fetch(base+url,init)) as typeof fetch;
  try{await assert.rejects(sendReport(input(),createReportRequest(),fetcher),{code:'report_protocol_unavailable'});assert.equal(requests,1);assert.equal(legacyWrites,0);assert.equal(REPORT_SUBMISSION_PATH,'/api/reports/v1');}
  finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
test('deployment: matching v1 server and client return a complete private receipt',()=>fixture(async f=>{
  const fetcher=((url,init)=>fetch(f.base+url,{...init,headers:{...f.headers,...init?.headers}})) as typeof fetch;
  const receipt=await sendReport(input(),createReportRequest(),fetcher);assert.equal(receipt.state,'pending');assert.ok(receipt.receivedAt);assert.equal((await f.store.operatorSnapshot()).reports.length,1);
}));
test('deployment: legacy and v1 aliases share one 3/min intake budget, including trailing slashes',()=>fixture(async f=>{
  const body={...input(),...createReportRequest()};for(const path of ['/api/reports','/api/REPORTS/V1','/api/reports/v1/'])assert.ok((await fetch(f.base+path,{method:'POST',headers:f.headers,body:JSON.stringify(body)})).ok);
  const r=await fetch(f.base+'/api/reports/',{method:'POST',headers:f.headers,body:JSON.stringify(body)});assert.equal(r.status,429);assert.equal((await f.store.operatorSnapshot()).reports.length,1);
}));
test('deployment: stale unkeyed citizen UI is rejected without writing a record',()=>fixture(async f=>{
  const r=await fetch(f.base+'/api/reports',{method:'POST',headers:f.headers,body:JSON.stringify(input())});assert.equal(r.status,400);assert.match((await r.json()).message,/새로고침/);assert.equal((await f.store.operatorSnapshot()).reports.length,0);
}));
test('deployment: v1 intake preserves origin/authentication and never grants operator rights',()=>fixture(async f=>{
  const r=await fetch(f.base+REPORT_SUBMISSION_PATH,{method:'POST',headers:{...f.headers,Origin:'https://elsewhere.invalid'},body:JSON.stringify({...input(),...createReportRequest()})});assert.equal(r.status,403);assert.equal((await f.store.operatorSnapshot()).reports.length,0);
  assert.equal((await fetch(f.base+'/api/operator')).status,401);
}));
test('deployment: receipt SW changes namespace without force-reloading an in-flight report',async()=>{
  const sw=await readFile('public/sw.js','utf8');assert.match(sw,/rainpath-v12-light-images-20261210/);assert.ok(!sw.includes('skipWaiting('));assert.ok(!sw.includes('clients.claim('));assert.match(sw,/url\.pathname\.startsWith\('\/api\/'\)/);
});
