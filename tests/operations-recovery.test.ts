import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { OperationsStore } from '../src/server/operationsStore';
import { createOperationsRouter } from '../src/server/operationsRouter';

// All evidence below is synthetic and lives only in a unique temporary directory.
const start=Date.parse('2026-10-18T00:00:00Z');
const at=(offset=0)=>new Date(start+offset).toISOString();
const report=()=>({requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex'),type:'침수',lat:34.88,lng:128.62,observedAt:at(),description:'격리 복구시험용 제보 원문',consent:true});
const review={state:'approved',summary:'격리 시험용 위험',source:'격리 시험용 검토 근거'};
const facility={shelterId:'isolated-shelter',operation:'open',remainingPlaces:null,access:'accessible',checkedAt:at(),expiresAt:at(60000),source:'격리 시험용 시설 근거',entrance:{lat:34.88,lng:128.62}};
const control={id:'isolated-control',synthetic:false,historical:false,availableAt:at(),validFrom:at(),validUntil:at(60000),sourceUrl:'https://www.geoje.go.kr/',license:'합성 시험 전용, 실제 공식 자료 아님',zone:{name:'격리 통제선',type:'통제',lat:34.88,lng:128.62,geometryKind:'line',footprint:{type:'LineString',coordinates:[[128.619,34.88],[128.621,34.88]]}}};
async function fixture(fn:(f:{path:string;dir:string;store:OperationsStore;clock:()=>number;setClock:(value:number)=>void})=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'rainpath-recovery-')),path=join(dir,'operations.json');let now=start;
  try{await fn({path,dir,store:new OperationsStore(path,()=>now),clock:()=>now,setClock:value=>{now=value}});}finally{await rm(dir,{recursive:true,force:true});}
}

test('operations recovery: backed-up approvals and private receipts survive restore, then expire without resurrection',()=>fixture(async f=>{
  const input=report(),receipt=await f.store.submitOnce(input);
  await f.store.review(receipt.id,review);await f.store.saveFacility(facility);await f.store.saveControl(control);
  const original=await readFile(f.path,'utf8'),backup=join(f.dir,'backup.json');await copyFile(f.path,backup);
  await writeFile(f.path,'damaged synthetic state');await assert.rejects(new OperationsStore(f.path,f.clock).publicSnapshot(),/저장소/);
  await copyFile(backup,f.path);assert.equal(await readFile(f.path,'utf8'),original);
  const restored=new OperationsStore(f.path,f.clock);
  assert.equal((await restored.findReceipt(input)).state,'approved');assert.equal((await restored.publicSnapshot()).hazards.length,2);
  assert.equal((await restored.publicSnapshot()).facilities[0].remainingPlaces,null);
  f.setClock(start+60000);assert.equal((await restored.publicSnapshot()).facilities.length,0);assert.equal((await restored.publicSnapshot()).hazards.length,1);
  f.setClock(start+7200000);assert.equal((await restored.findReceipt(input)).state,'expired');assert.equal((await restored.publicSnapshot()).hazards.length,0);
  assert.equal(await readFile(f.path,'utf8'),original);
}));

test('operations recovery: withdrawal survives process-store restart and purging removes originals and identities',()=>fixture(async f=>{
  const input=report(),receipt=await f.store.submitOnce(input);await f.store.review(receipt.id,review);await f.store.saveControl(control);
  await f.store.review(receipt.id,{...review,state:'withdrawn'});await f.store.withdrawControl(control.id);
  const restarted=new OperationsStore(f.path,f.clock);assert.equal((await restarted.publicSnapshot()).hazards.length,0);
  assert.equal((await restarted.findReceipt(input)).state,'withdrawn');await assert.rejects(restarted.review(receipt.id,review),/다시 승인/);
  f.setClock(start+7*86400000);await restarted.purgeRetainedRecords();
  const disk=await readFile(f.path,'utf8');assert.ok(!disk.includes(input.description));assert.ok(!disk.includes(input.requestId));
  await assert.rejects(restarted.findReceipt(input),{status:404});
}));

test('operations recovery: corrupt persisted facility periods, access, capacity and entrances fail closed',()=>fixture(async f=>{
  await f.store.saveFacility(facility);const pristine=await readFile(f.path,'utf8');
  for(const patch of [{remainingPlaces:-1},{remainingPlaces:'0'},{access:'unvalidated'},{operation:'closed',remainingPlaces:3},{expiresAt:at(25*3600000)},{entrance:{lat:0,lng:0}},{checkedAt:'bad'}]){
    const state=JSON.parse(pristine);Object.assign(state.facilities[0],patch);await writeFile(f.path,JSON.stringify(state));
    await assert.rejects(new OperationsStore(f.path,f.clock).publicSnapshot(),/저장소/);
  }
}));

test('operations recovery: changed official geometry metadata or source cannot enter guidance after restart',()=>fixture(async f=>{
  await f.store.saveControl(control);const pristine=await readFile(f.path,'utf8');
  const mutations=[(c:any)=>{c.zone.footprint={type:'Point',coordinates:[128.62,34.88]}},(c:any)=>{c.zone.severity='warning'},(c:any)=>{c.zone.expiresAt=at(86400000)},(c:any)=>{c.sourceUrl='https://invalid.example/'},(c:any)=>{c.validUntil=at(25*3600000)}];
  for(const mutate of mutations){const state=JSON.parse(pristine);mutate(state.controls[0]);await writeFile(f.path,JSON.stringify(state));await assert.rejects(f.store.publicSnapshot(),/저장소/);}
}));

test('operations recovery: corrupted expiry, review history or receipt payload is not silently trusted',()=>fixture(async f=>{
  const receipt=await f.store.submitOnce(report());await f.store.review(receipt.id,review);const pristine=await readFile(f.path,'utf8');
  const mutations=[(r:any)=>{r.expiresAt=at(3*3600000)},(r:any)=>{r.history=[]},(r:any)=>{r.history[1].state='pending'},(r:any)=>{r.reviewedAt=at(7200000)},(r:any)=>{r.description='검토 이후 변조한 합성 원문'}];
  for(const mutate of mutations){const state=JSON.parse(pristine);mutate(state.reports[0]);await writeFile(f.path,JSON.stringify(state));await assert.rejects(f.store.publicSnapshot(),/저장소/);}
}));

test('operations recovery: duplicate facility IDs and negative revisions reject the complete snapshot',()=>fixture(async f=>{
  await f.store.saveFacility(facility);const pristine=await readFile(f.path,'utf8');
  for(const mutate of [(s:any)=>s.facilities.push({...s.facilities[0]}),(s:any)=>{s.revision=-1}]){
    const state=JSON.parse(pristine);mutate(state);await writeFile(f.path,JSON.stringify(state));await assert.rejects(f.store.publicSnapshot(),/저장소/);
  }
}));

test('operations recovery: failed atomic replacement gives no acceptance or OS path, removes temporary plaintext, then permits retry',()=>fixture(async f=>{
  let obstruct=true;
  const store=new OperationsStore(f.path,()=>{if(obstruct)mkdirSync(f.path);return start});
  const app=express();app.use(express.json());const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`,input=report();
  app.use('/api',createOperationsRouter(store,{publicOrigin:base,operatorToken:randomBytes(32).toString('hex')}));
  const post=()=>fetch(base+'/api/reports/v1',{method:'POST',headers:{Origin:base,'Content-Type':'application/json','X-RainPath-Action':'1'},body:JSON.stringify(input)});
  try{
    const response=await post();assert.equal(response.status,503);const message=await response.text();assert.match(message,/접수 완료가 아닙니다/);assert.ok(!message.includes(f.dir));assert.ok(!message.includes(input.receiptToken));
    assert.deepEqual(await readdir(f.dir),['operations.json']);
    await rm(f.path,{recursive:true});obstruct=false;
    const retry=await post();assert.equal(retry.status,201);assert.equal((await store.operatorSnapshot()).reports.length,1);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
}));
