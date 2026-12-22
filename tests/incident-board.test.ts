import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {alertCandidates,applyIncidentChange,canTransition,dailyReport,incidentFromCandidate,incidentSummary,rainCandidates,reportCandidates,warningCandidates,DEFAULT_ASSIGNEE} from '../src/domain/incidentRules';
import {IncidentStore} from '../src/server/incidentStore';
import {IncidentBoard,demoIncidentSeeds} from '../src/control/IncidentBoard';
import {feedChips} from '../src/control/FeedWatchBar';
const now=Date.parse('2026-11-01T11:00:00Z');
const observedAt='2026-11-01T10:00:00.000Z';

test('auto-intake rules: 30 mm rain, land heavy-rain warnings, flood-related alerts, pending reports only',()=>{
 const rain=rainCandidates([{code:'4831000000',name:'경상남도 거제시',district:'거제시',rain60:35.5,stations:2,observedAt},{code:'4812000000',name:'경상남도 창원시',district:'창원시',rain60:29.9,stations:4,observedAt},{code:'4813000000',name:'경상남도 진주시',district:'진주시',rain60:null,rainHr1:40,stations:1,observedAt}]);
 assert.deepEqual(rain.map(c=>c.title),['거제시 60분 강수 35.5 mm','진주시 60분 강수 40 mm']);assert.equal(rain[0].key,'rain:4831000000:'+observedAt);
 assert.deepEqual(rain.map(c=>c.severity),['medium','medium']);assert.equal(rainCandidates([{code:'4831000000',name:'경상남도 거제시',district:'거제시',rain60:55,stations:1,observedAt}])[0].severity,'high');
 const warnings=warningCandidates([{regionId:'L1082200',regionName:'거제시',regionUpName:'경상남도',issuedAt:observedAt,kind:'호우',level:'주의',command:'발표',sea:false},{regionId:'S1',regionName:'남해동부앞바다',issuedAt:observedAt,kind:'풍랑',level:'주의',command:'발표',sea:true},{regionId:'L2',regionName:'통영시',issuedAt:observedAt,kind:'호우',level:'주의',command:'해제',sea:false}]);
 assert.deepEqual(warnings.map(w=>w.title),['거제시 호우주의보 발표']);
 const alerts=alertCandidates([{id:'1',issuedAt:observedAt,text:'고현천 범람 우려 저지대 주민 대피 바랍니다',regions:['경상남도 거제시']},{id:'2',issuedAt:observedAt,text:'에어쇼 소음 유의',regions:['경상북도 예천군']}]);
 assert.equal(alerts.length,1);assert.equal(alerts[0].key,'alert:1');assert.match(alerts[0].evidence,/범람/);assert.equal(alerts[0].severity,'high');assert.equal(warnings[0].severity,'medium');
 const reports=reportCandidates([{id:'r1',type:'침수',observedAt,description:'시장 앞 침수',state:'pending'},{id:'r2',type:'통제',observedAt,description:'x',state:'approved'}]);
 assert.deepEqual(reports.map(r=>r.key),['report:r1']);assert.equal(reports[0].severity,'medium');
});
test('incident state machine requires notes, forbids illegal jumps and keeps full history',()=>{
 const inc=incidentFromCandidate(rainCandidates([{code:'4831000000',name:'경상남도 거제시',district:'거제시',rain60:35.5,stations:2,observedAt}])[0],'id-1',now);
 assert.equal(inc.state,'new');assert.equal(inc.assignee,DEFAULT_ASSIGNEE);assert.equal(inc.history.length,1);
 assert.equal(canTransition('new','replied'),false);assert.throws(()=>applyIncidentChange(inc,{state:'replied',note:'x',actor:'a'},now),/INCIDENT_TRANSITION/);
 const checking=applyIncidentChange(inc,{state:'checking',note:'현장 전화 확인 시작',actor:'이승민'},now+60_000);
 const requested=applyIncidentChange(checking,{state:'requested',note:'재난상황실에 배수펌프 요청',actor:'이승민',dueAt:new Date(now+3600_000).toISOString()},now+120_000);
 assert.equal(requested.history.length,3);assert.equal(requested.dueAt,new Date(now+3600_000).toISOString());assert.equal(requested.history[0].note,'자동 접수 · 전국 강수 자동 수집');
 const summary=incidentSummary([inc,requested]);assert.equal(summary.open,2);assert.equal(summary.needsCheck,1);
 const report=dailyReport([requested],[{id:'j',at:new Date(now).toISOString(),actor:'시스템',kind:'auto',text:'t'}],'2026-11-01');
 assert.equal(report.createdCount,1);assert.equal(report.bySource.rain,1);assert.equal(report.entries.length,1);
});
test('incident store de-duplicates auto intake, persists, validates notes and logs feed state changes once',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rainpath-incidents-'));let clock=now;
 try{
  const store=new IncidentStore(join(dir,'incidents.v1.json'),()=>clock);
  const cands=rainCandidates([{code:'4831000000',name:'경상남도 거제시',district:'거제시',rain60:35.5,stations:2,observedAt}]);
  assert.equal((await store.upsertAuto(cands)).created,1);assert.equal((await store.upsertAuto(cands)).created,0,'same key must not be re-created');
  const snap=await store.snapshot();assert.equal(snap.incidents.length,1);assert.equal(snap.journal.length,1);
  const id=snap.incidents[0].id;
  await assert.rejects(store.update(id,{state:'checking',note:'x',actor:'이승민'}),/메모/);
  await assert.rejects(store.update(id,{state:'checking',note:'010-1234-5678 로 연락',actor:'이승민'}),/전화번호/);
  await assert.rejects(store.update(id,{state:'closed',note:'바로 완료',actor:'이승민'}).then(()=>store.update(id,{state:'replied',note:'잘못된 전환',actor:'이승민'})),/바꿀 수 없습니다/);
  clock+=60_000;const reopened=await store.update(id,{state:'checking',note:'재확인 시작',actor:'이승민'});assert.equal(reopened.state,'checking');assert.equal(reopened.history.length,3);
  assert.equal(await store.recordFeed('전국 강수','received',''),true);assert.equal(await store.recordFeed('전국 강수','received',''),false);assert.equal(await store.recordFeed('전국 강수','error','NATIONAL_FETCH_FAILED'),true);
  const restarted=new IncidentStore(join(dir,'incidents.v1.json'),()=>clock);const again=await restarted.snapshot();
  assert.equal(again.incidents[0].history.length,3);assert.ok(again.journal.some(e=>e.kind==='system'&&/received → error/.test(e.text)));
  const manual=await restarted.create({title:'고현동 사거리 침수 전화',regionName:'경상남도 거제시 고현동',evidence:'주민 유선 신고 · 수심 미확인',actor:'이승민'});assert.equal(manual.source,'manual');assert.equal(manual.assignee,DEFAULT_ASSIGNEE);
  const report=await restarted.report('2026-11-01');assert.equal(report.createdCount,2);await assert.rejects(restarted.report('bad'),/YYYY-MM-DD/);
  const summary=await restarted.summary();assert.equal(summary.open,2);assert.equal(summary.needsCheck,1);assert.deepEqual(Object.keys(summary).sort(),['high','needsCheck','open','overdue','updatedAt'],'public summary exposes counts only');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('demo seeds follow the same rules and the board renders them without claiming safety',()=>{
 const seeds=demoIncidentSeeds({label:'거제시',province:'경상남도',district:'거제시',rain:60},true,[{id:'demo-report-1',kind:'침수',description:'시장 앞 횡단보도에 물',state:'대기'},{id:'demo-report-3',kind:'통제',description:'차단봉',state:'보류'}],now);
 assert.deepEqual(seeds.map(s=>s.source),['rain','warning','report']);assert.ok(seeds.every(s=>s.synthetic));
 const html=renderToStaticMarkup(React.createElement(IncidentBoard,{mode:'demo',demoSeeds:seeds,demoLabel:'거제시'}));
 assert.match(html,/사건 대응 보드/);assert.match(html,/합성 시연/);assert.match(html,/확인 필요 3/);assert.match(html,/거제시 60분 강수 60 mm/);assert.match(html,/호우주의보 발표/);assert.match(html,/메모 없이는 상태를 바꿀 수 없습니다/);assert.doesNotMatch(html,/안전합니다/);
 const live=renderToStaticMarkup(React.createElement(IncidentBoard,{mode:'live'}));assert.match(live,/운영자 인증값/);
});
test('feed watch chips flag failures and stale data instead of hiding them',()=>{
 const chips=feedChips({data:{checkedAt:'',rain:{state:'received',observedAt:new Date(now-20*60_000).toISOString(),stationCount:734,matchedStations:734,districts:[],message:''},warnings:{state:'received',fetchedAt:new Date(now-5*60_000).toISOString(),items:[],message:''},alerts:{state:'error',items:[],message:'',code:'ALERT_FETCH_FAILED'}},failed:false,loading:false},[{id:'weather',label:'기상청',state:'received',at:new Date(now-130*60_000).toISOString()},{id:'river',label:'홍수통제소',state:'error'}],now);
 assert.deepEqual(chips.map(c=>c.id+':'+c.tone),['rain:ok','warning:ok','alert:bad','weather:warn','river:bad']);
 assert.equal(chips.find(c=>c.id==='rain')?.text,'20분 전');
});
