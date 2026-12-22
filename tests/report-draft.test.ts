// 11-11 관제 일일 상황보고 초안: 사실 목록에 사람 이름·연락처가 없고, 키가 없으면 규칙 초안을 돌려준다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyIncidentChange,dailyReport,incidentFromCandidate,kstDay,type JournalEntry} from '../src/domain/incidentRules';
import {reportFacts,ruleReportDraft} from '../src/domain/reportDraft';
import {draftDailyReport} from '../src/server/dailyReportDraft';

const now=Date.parse('2026-08-17T02:00:00Z');const day=kstDay(new Date(now).toISOString());
let a=incidentFromCandidate({key:'warning:x',source:'warning',severity:'high',title:'거제시 호우경보 발표',regionName:'경상남도 거제시',evidence:'기상청 특보',observedAt:new Date(now).toISOString(),synthetic:false},'a',now,'홍길동');
a=applyIncidentChange(a,{state:'checking',note:'상황실 전화 010-1234-5678 로 공유',actor:'김담당'},now+60000);
const b=incidentFromCandidate({key:'report:y',source:'report',severity:'medium',title:'시민 제보 · 지하차도',regionName:'제보 좌표 34.88, 128.62',evidence:'물 고임',observedAt:new Date(now).toISOString(),synthetic:false},'b',now,'홍길동');
const journal:JournalEntry[]=[{id:'j1',at:new Date(now+120000).toISOString(),actor:'김담당',kind:'manual',text:'재난상황실에 고현동 상황 유선 전달'},{id:'j2',at:new Date(now).toISOString(),actor:'시스템',kind:'auto',text:'자동 접수 · 거제시 호우경보 발표'}];
const report=dailyReport([a,b],journal,day);

test('facts contain incidents, last actions and operator notes but no person names or phone numbers',()=>{
  const facts=reportFacts(report,true);
  assert.match(facts,/신규 접수 2건/);assert.match(facts,/\[심각\]\[확인 중\] 거제시 호우경보 발표/);assert.match(facts,/재난상황실에 고현동 상황 유선 전달/);
  assert.doesNotMatch(facts,/홍길동|김담당|010-1234-5678/);
  assert.doesNotMatch(facts,/자동 접수 · 거제시/,'자동 일지는 사건 목록과 중복이라 빼고 보낸다');
});

test('rule draft has the five-part shape and the not-a-warning caution',()=>{
  const d=ruleReportDraft(report,true);
  assert.match(d,/^\[\d{4}-\d{2}-\d{2} 관제 상황보고\]/);assert.match(d,/1\. 개요: 신규 접수 2건/);assert.match(d,/침수 확정·공식 경보가 아닙니다/);
  assert.doesNotMatch(d,/홍길동|김담당/);
});

test('without an API key the server returns the rule draft',async()=>{
  const saved=process.env.ANTHROPIC_API_KEY;delete process.env.ANTHROPIC_API_KEY;
  try{const v=await draftDailyReport(report,true);assert.equal(v.source,'rule');assert.match(v.draft,/관제 상황보고/);}finally{if(saved!==undefined)process.env.ANTHROPIC_API_KEY=saved;}
});
