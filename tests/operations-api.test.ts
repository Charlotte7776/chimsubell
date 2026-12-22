import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {OperationsStore} from '../src/server/operationsStore';
import {createOperationsRouter} from '../src/server/operationsRouter';

test('report API enforces same-origin, explicit consent, reviewer authentication, privacy and withdrawal',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'rainpath-ops-http-')),secret=randomBytes(32).toString('hex'),app=express();app.use(express.json({limit:'100kb'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api',createOperationsRouter(new OperationsStore(join(directory,'ops.json')),{publicOrigin:base,operatorToken:secret}));
  const body={type:'침수',lat:34.88,lng:128.62,description:'합성 테스트 전용 비공개 원문',observedAt:new Date(Date.now()-60000).toISOString(),consent:true,requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex')};
  const headers={'Content-Type':'application/json','X-RainPath-Action':'1',Origin:base};
  try {
    assert.equal((await fetch(base+'/api/community?lat=0&lng=0')).status,400);
    assert.equal((await fetch(base+'/api/operator')).status,401);
    assert.equal((await fetch(base+'/api/operator',{headers:{Authorization:'Bearer wrong'}})).status,401);
    assert.equal((await fetch(base+'/api/reports',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body:JSON.stringify(body)})).status,403);
    assert.equal((await fetch(base+'/api/reports',{method:'POST',headers:{...headers,'X-RainPath-Action':''},body:JSON.stringify(body)})).status,403);
    const accepted=await fetch(base+'/api/reports',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(accepted.status,201);const receipt=await accepted.json();assert.equal(receipt.state,'pending');
    const getPublic=()=>fetch(base+'/api/community?lat=34.88&lng=128.62').then(r=>r.json());
    assert.equal((await getPublic()).hazards.length,0);
    const operatorHeaders={...headers,Authorization:'Bearer '+secret};
    const privateResponse=await fetch(base+'/api/operator',{headers:operatorHeaders});assert.equal(privateResponse.headers.get('cache-control'),'no-store');const privateData=await privateResponse.json();assert.equal(privateData.reports[0].description,body.description);
    const approval={state:'approved',summary:'합성 공개 위험 지점',source:'로컬 통합시험 확인 근거'};
    assert.equal((await fetch(base+'/api/operator/reports/'+receipt.id,{method:'POST',headers,body:JSON.stringify(approval)})).status,401);
    assert.equal((await fetch(base+'/api/operator/reports/'+receipt.id,{method:'POST',headers:operatorHeaders,body:JSON.stringify(approval)})).status,200);
    const published=await getPublic();assert.equal(published.hazards.length,1);assert.ok(!JSON.stringify(published).includes(body.description));assert.ok(!JSON.stringify(published).includes(secret));
    assert.equal((await fetch(base+'/api/operator/reports/'+receipt.id,{method:'POST',headers:operatorHeaders,body:JSON.stringify({...approval,state:'withdrawn'})})).status,200);assert.equal((await getPublic()).hazards.length,0);
    const check={shelterId:'synthetic-fixture',operation:'open',remainingPlaces:0,access:'unknown',checkedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),source:'로컬 합성 시설 확인'};
    assert.equal((await fetch(base+'/api/operator/facilities',{method:'POST',headers:operatorHeaders,body:JSON.stringify(check)})).status,200);assert.equal((await getPublic()).facilities[0].remainingPlaces,0);
    // Rejected cross-origin attempts also consume the anonymous intake budget.
    const limited=await fetch(base+'/api/reports',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');
  } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});}
});
test('operator endpoints remain locked with missing or short secret, not a default password',async()=>{
  for (const token of [undefined,'short']) {
    const app=express(),directory=await mkdtemp(join(tmpdir(),'rainpath-locked-'));
    app.use('/api',createOperationsRouter(new OperationsStore(join(directory,'state.json')),{publicOrigin:'https://rainpath.example',operatorToken:token}));
    const server=app.listen(0,'127.0.0.1');await once(server,'listening');
    try {const base=`http://127.0.0.1:${(server.address() as any).port}`;assert.equal((await fetch(base+'/api/operator')).status,503);
      const response=await fetch(base+'/api/reports',{method:'POST',headers:{Origin:'https://rainpath.example','Content-Type':'application/json','X-RainPath-Action':'1'},body:'{}'});assert.equal(response.status,503);
      assert.equal((await fetch(base+'/api/community?lat=34.88&lng=128.62').then(r=>r.json())).reviewEnabled,false);}
    finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});}
  }
});
