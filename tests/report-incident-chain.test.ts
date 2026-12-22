// 11-11 제보 → 관제 종단: 제보 즉시 사건 접수, 담당 지정·완료, 검토 결과의 사건 이력 기록, 일일 보고 반영.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {OperationsStore} from '../src/server/operationsStore';
import {IncidentStore} from '../src/server/incidentStore';
import {createOperationsRouter} from '../src/server/operationsRouter';
import {reportCandidates} from '../src/domain/incidentRules';

test('untouched automatic incidents close after their evidence window; touched ones and citizen reports stay open',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rainpath-expire-'));let now=Date.parse('2026-11-11T00:00:00Z');
  const store=new IncidentStore(join(dir,'i.json'),()=>now);
  try{
    const at=new Date(now).toISOString();
    await store.upsertAuto([{key:'rain:a',source:'rain',severity:'high',title:'강수 54mm',regionName:'서귀포시',evidence:'e',observedAt:at,synthetic:false},
      {key:'warning:b',source:'warning',severity:'high',title:'호우경보',regionName:'서귀포시',evidence:'e',observedAt:at,synthetic:false},
      {key:'warning:c',source:'warning',severity:'high',title:'호우경보 확인중',regionName:'서귀포시',evidence:'e',observedAt:at,synthetic:false},
      {key:'report:d',source:'report',severity:'medium',title:'시민 제보',regionName:'x',evidence:'e',observedAt:at,synthetic:false}]);
    const touched=(await store.snapshot()).incidents.find(i=>i.key==='warning:c')!;await store.update(touched.id,{state:'checking',note:'확인 시작',actor:'담당'});
    now+=4*3600_000;assert.equal(await store.expireAuto(),1,'3시간 지난 강수만');
    now+=9*3600_000;assert.equal(await store.expireAuto(),1,'12시간 지난 특보(손대지 않은 것)만');
    const s=await store.snapshot();const by=(k:string)=>s.incidents.find(i=>i.key===k)!;
    assert.equal(by('rain:a').state,'closed');assert.match(by('rain:a').history.at(-1)!.note,/처리 완료 아님/);
    assert.equal(by('warning:c').state,'checking');assert.equal(by('report:d').state,'new');
    assert.ok(s.journal.some(e=>e.kind==='system'&&/자동 종료/.test(e.text)));
    assert.equal(await store.expireAuto(),0);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('citizen report reaches the incident board immediately and its review is recorded on the incident',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'rainpath-chain-')),secret=randomBytes(32).toString('hex'),app=express();app.use(express.json({limit:'100kb'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
  const ops=new OperationsStore(join(directory,'ops.json')),incidents=new IncidentStore(join(directory,'incidents.json'));
  // server.ts intakeReports 와 같은 규칙: 만료 제외, 좌표를 지역란에.
  const intakeReports=async()=>{const s=await ops.operatorSnapshot();const now=Date.now();
    await incidents.upsertAuto(reportCandidates(s.reports.filter(r=>Date.parse(r.expiresAt)>now).map(r=>({id:r.id,type:r.type,observedAt:r.observedAt,description:r.description,state:r.state,regionName:`제보 좌표 ${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}`}))));};
  let slowRefreshCalls=0;
  app.use('/api',createOperationsRouter(ops,{publicOrigin:base,operatorToken:secret,incidents,intakeReports,refreshIncidents:async()=>{slowRefreshCalls++;}}));
  const headers={'Content-Type':'application/json','X-RainPath-Action':'1',Origin:base},auth={...headers,Authorization:'Bearer '+secret};
  const body={type:'지하차도',lat:34.8806,lng:128.6211,description:'합성 시험 지하차도 입구 물 고임',observedAt:new Date(Date.now()-60000).toISOString(),consent:true,requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex')};
  try{
    const accepted=await fetch(base+'/api/reports/v1',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(accepted.status,201);const receipt=await accepted.json();
    // 보드를 열기 전에도 공개 요약에 '확인 필요'가 잡혀야 관제 알림이 뜬다.
    const summary=await (await fetch(base+'/api/incidents/summary')).json();assert.equal(summary.needsCheck,1);assert.equal(summary.pendingReports,1);
    const replay=await fetch(base+'/api/reports/v1',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(replay.status,200);
    let snap=await (await fetch(base+'/api/operator/incidents',{headers:auth})).json();
    assert.equal(snap.incidents.length,1,'같은 제보 재전송은 사건을 하나만 만든다');
    const incident=snap.incidents[0];assert.equal(incident.key,`report:${receipt.id}`);assert.equal(incident.regionName,'제보 좌표 34.8806, 128.6211');assert.equal(incident.severity,'medium');
    assert.ok(slowRefreshCalls>=1);
    const change=(b:object)=>fetch(base+`/api/operator/incidents/${incident.id}`,{method:'POST',headers:auth,body:JSON.stringify({actor:'시험 담당',...b})});
    assert.equal((await change({state:'checking',note:'CCTV 확인 시작'})).status,200);
    assert.equal((await change({state:'assigned',assignee:'도로과 당직',dueAt:new Date(Date.now()+1800000).toISOString(),note:'현장 확인 지정'})).status,200);
    assert.equal((await change({state:'closed',note:'배수 완료 확인'})).status,200);
    assert.equal((await change({state:'assigned',note:'잘못된 전이'})).status,400);
    assert.equal((await fetch(base+`/api/operator/reports/${receipt.id}`,{method:'POST',headers:auth,body:JSON.stringify({state:'approved',source:'관제 CCTV 확인 근거',summary:'지하차도 입구 물 고임'})})).status,200);
    snap=await (await fetch(base+'/api/operator/incidents',{headers:auth})).json();
    const after=snap.incidents[0];assert.equal(after.state,'closed','검토 기록은 사건 상태를 바꾸지 않는다');
    assert.match(after.history.at(-1).note,/제보 검토 승인 · 관제 CCTV 확인 근거/);
    assert.equal(snap.incidents.length,1,'검토 후 재조회해도 사건이 늘지 않는다');
    const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const report=await (await fetch(base+`/api/operator/report?date=${day}`,{headers:auth})).json();
    assert.equal(report.createdCount,1);assert.equal(report.closedCount,1);assert.equal(report.created[0].assignee,'도로과 당직');assert.ok(JSON.stringify(report.entries).includes('배수 완료 확인'));
    // 사건이 없는 제보 키에 대한 기록은 아무것도 하지 않는다.
    assert.equal(await incidents.annotateByKey('report:missing','기록 없음'),false);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(directory,{recursive:true,force:true});}
});
