import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {OperationsStore,validateControl,validateReport} from '../src/server/operationsStore';
import {createOperationsRouter} from '../src/server/operationsRouter';

// Synthetic HTTP fixtures only. Never send reports or authentication probes to production.
async function fixture(fn:(base:string,token:string)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'rainpath-security-')),token=randomBytes(32).toString('hex');
  const app=express();app.use(express.json({limit:'100kb'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api',createOperationsRouter(new OperationsStore(join(dir,'state.json')),{publicOrigin:base,operatorToken:token}));
  try{await fn(base,token);}finally{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));await rm(dir,{recursive:true,force:true});}
}
const observedAt=new Date(Date.now()-60000).toISOString();
const body={type:'침수',lat:34.88,lng:128.62,description:'합성 보안 점검용 물 고임',observedAt,consent:true};
for(const mode of ['missing-origin','cross-site','missing-action','wrong-content-type'] as const)
  test(`security boundary: ${mode} cannot create a report`,()=>fixture(async(base)=>{
    const headers:Record<string,string>={Origin:base,'X-RainPath-Action':'1','Content-Type':'application/json'};
    if(mode==='missing-origin')delete headers.Origin;
    if(mode==='cross-site')headers['Sec-Fetch-Site']='cross-site';
    if(mode==='missing-action')delete headers['X-RainPath-Action'];
    if(mode==='wrong-content-type')headers['Content-Type']='text/plain';
    const response=await fetch(base+'/api/reports',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal(response.status,403);assert.equal(response.headers.get('cache-control'),'no-store');
    const snapshot=await fetch(base+'/api/operator',{headers:{Authorization:'Bearer wrong'}});
    assert.equal(snapshot.status,401);
  }));
for(const operation of ['/operator/facilities','/operator/controls','/operator/reports/synthetic-id','/operator/controls/synthetic-id/withdraw'])
  test(`security boundary: unauthenticated write to ${operation} is denied`,()=>fixture(async(base)=>{
    const response=await fetch(base+'/api'+operation,{method:'POST',headers:{Origin:base,'X-RainPath-Action':'1','Content-Type':'application/json'},body:'{}'});
    assert.equal(response.status,401);assert.equal((await response.json()).ok,false);
  }));
test('security boundary: public snapshot and errors never echo a supplied bearer token',()=>fixture(async(base,token)=>{
  const denied=await fetch(base+'/api/operator',{headers:{Authorization:'Bearer '+token+'-wrong'}});
  const text=await denied.text();assert.equal(denied.status,401);assert.ok(!text.includes(token));
  const publicResult=await fetch(base+'/api/community?lat=34.88&lng=128.62',{headers:{Origin:'https://synthetic-external.example'}});
  assert.equal(publicResult.headers.get('access-control-allow-origin'),null);assert.equal(publicResult.headers.get('cache-control'),'no-store');
  const publicBody=await publicResult.text();assert.ok(!publicBody.includes(token));assert.ok(!publicBody.includes('reports'));
}));
test('security boundary: extra client privilege fields do not survive report normalization',()=>{
  const result=validateReport({...body,state:'approved',summary:'injected approval',reviewedAt:observedAt,reviewSource:'client-controlled',history:[{state:'approved'}]});
  assert.deepEqual(Object.keys(result).sort(),['description','lat','lng','observedAt','type']);
});
test('security boundary: lookalike, credential-bearing and query-bearing official URLs are rejected',()=>{
  const now=Date.parse('2026-10-15T12:00:00Z'),iso=(offset=0)=>new Date(now+offset).toISOString();
  const input={id:'fixture',synthetic:false,historical:false,availableAt:iso(),validFrom:iso(),validUntil:iso(60000),sourceUrl:'https://www.geoje.go.kr/',license:'synthetic fixture only',zone:{name:'합성 도형 시험',type:'통제',lat:34.88,lng:128.62,geometryKind:'line',footprint:{type:'LineString',coordinates:[[128.61,34.88],[128.62,34.88]]}}};
  for(const sourceUrl of ['https://geoje.go.kr.evil.example/','https://geoje-go.kr/','https://user:password@www.geoje.go.kr/','https://www.geoje.go.kr/?authKey=synthetic','https://www.geoje.go.kr/#synthetic'])assert.throws(()=>validateControl({...input,sourceUrl},now));
});
test('security boundary: template and future credential files stay outside the runtime image inputs',async()=>{
  const dockerignore=await readFile('.dockerignore','utf8');
  for(const pattern of ['.env*','*.pem','*.key','.git'])assert.ok(dockerignore.split(/\r?\n/).includes(pattern));
  const dockerfile=await readFile('Dockerfile','utf8');assert.match(dockerfile,/USER node/);
  assert.ok(!/COPY\s+--from=build[^\n]*\/app\s+\./.test(dockerfile),'do not copy the entire build workspace into runtime');
});
