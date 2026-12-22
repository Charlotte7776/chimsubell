// 11-27 심사·견학용: 관리자 키 없이도 관제 화면을 모두 열고 눌러 볼 수 있다(체험 · 저장 안 함).
// 실제 저장·제보 원문·담당자 메모는 관리자 키가 있어야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {savesToServer} from '../src/control/ShelterStatusPanel';
import {publicIncident, publicIncidentSnapshot, PUBLIC_REPORT_EVIDENCE} from '../src/domain/publicIncidents';
import type {Incident} from '../src/domain/incidentRules';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const panel = read('../src/control/ShelterStatusPanel.tsx');
const cctv = read('../src/control/ShelterCctv.tsx');
const board = read('../src/control/IncidentBoard.tsx');
const router = read('../src/server/operationsRouter.ts');
const ops = read('../src/components/OperationsWorkspace.tsx');

test('대피시설: 서버 저장은 실데이터 + 32자 이상 확인된 키일 때만, 나머지는 화면 안 체험', () => {
  assert.equal(savesToServer(false, ''), false);
  assert.equal(savesToServer(false, 'x'.repeat(31)), false);
  assert.equal(savesToServer(false, 'x'.repeat(32)), true);
  assert.equal(savesToServer(true, 'x'.repeat(40)), false);
});

test('대피시설: 상태 버튼은 키 없이도 보이고, 체험이면 fetch 없이 화면만 바꾼다', () => {
  assert.match(panel, /<div className="shelter-status-actions" role="group"/);
  assert.doesNotMatch(panel, /\{canEdit&&<div className="shelter-status-actions"/);
  assert.match(panel, /if\(!real\)\{const body=shelterStatusBody\(s\.id,action,previous\) as FacilityCheck;setSaved\(v=>\(\{\.\.\.v,\[s\.id\]:body\}\)\);setMessage\([^;]*저장 안 함[^;]*;return;\}/);
  assert.match(panel, /<ShelterCctv [^>]*operator=\{real\}/);
});

test('대피시설: 키는 읽기 전용 조회로 확인한 뒤에만 보관, 저장 중 401이면 잠근다', () => {
  assert.match(panel, /fetch\('\/api\/operator',\{headers:\{Authorization:'Bearer '\+draft\}/);
  assert.ok(panel.indexOf('sessionStorage.setItem(TOKEN_KEY,draft)') > panel.indexOf('관리자 키가 맞지 않습니다'));
  assert.match(panel, /if\(r\.status===401\|\|r\.status===403\)\{lock\(\);/);
});

test('CCTV: 키 없으면 체험 경로로 AI 판독, 평상시 저장(덮어쓰기)은 관리자만', () => {
  assert.match(cctv, /const useOperator=operator&&!synthetic&&token\.length>=32;/);
  assert.match(cctv, /\(useOperator\?'\/api\/operator\/cctv\/':'\/api\/demo\/cctv\/'\)/);
  assert.match(cctv, /\{operator&&!synthetic&&<button/, '11-30: 평상시 저장 버튼은 관리자 화면에서만');
  assert.match(router, /router\.post\('\/demo\/cctv\/baseline'[\s\S]{0,120}jsonError\(403/, '11-30: 키 없는 평상시 저장 차단');
  assert.match(router, /router\.post\('\/demo\/cctv\/judge'[\s\S]{0,200}if \(!cam\) return jsonError\(400/);
  assert.match(router, /demoHour\.count >= eventLimit\(120,400\)/, '시간당 120회 한도(12/11 행사 날만 400)');
});

test('제보 묶음 AI 정리: 키 없이 공개 경로(같은 묶음 10분 재사용·시간당 120회), 사건 등록은 관리자 키', () => {
  assert.match(router, /router\.post\('\/clusters\/summary', clusterSummary\(true\)\);/);
  assert.match(router, /router\.post\('\/operator\/clusters\/summary', clusterSummary\(false\)\);/);
  assert.match(router, /clusterHour\.count >= eventLimit\(120,400\)/);
  const cluster = read('../src/control/LiveClusterPanel.tsx');
  assert.match(cluster, /fetch\(op \? '\/api\/operator\/clusters\/summary' : '\/api\/clusters\/summary'/);
  assert.match(cluster, /if \(t\.length < 32\) \{ setMessage\('사건 등록은/);
});

const inc = (over: Partial<Incident>): Incident => ({id: 'i1', key: 'k', source: 'rain', severity: 'medium', title: 't', regionName: '거제시', evidence: '60분 강수 35mm', observedAt: '2026-11-27T00:00:00Z', createdAt: '2026-11-27T00:00:00Z', updatedAt: '2026-11-27T00:00:00Z', state: 'checking', assignee: '김담당 010-1234-5678', synthetic: false, history: [{at: '2026-11-27T00:01:00Z', actor: '김담당', note: '현장 전화 010-1234-5678', state: 'checking'}, {at: '2026-11-27T00:00:00Z', actor: '시스템', note: '자동 접수', state: 'new'}], ...over});

test('읽기 전용 사건: 제보 원문·담당자 이름·메모를 가리고 자동 근거는 남긴다', () => {
  const rain = publicIncident(inc({}));
  assert.equal(rain.evidence, '60분 강수 35mm');
  assert.equal(rain.assignee, '담당자');
  assert.equal(rain.history[0].actor, '담당자');
  assert.doesNotMatch(JSON.stringify(rain), /010-1234-5678|김담당/);
  assert.equal(rain.history[1].note, '자동 접수');
  const report = publicIncident(inc({source: 'report', evidence: '제보 시각 · 우리집 앞 101동 물 참 010-9999-0000'}));
  assert.equal(report.evidence, PUBLIC_REPORT_EVIDENCE);
  const snap = publicIncidentSnapshot({revision: 3, incidents: [inc({})], journal: [{id: 'j1', at: 'x', actor: '김담당', kind: 'manual', text: '개인 메모'}, {id: 'j2', at: 'y', actor: '시스템', kind: 'auto', text: '자동 접수 · 강수'}]});
  assert.equal(snap.readOnly, true);
  assert.deepEqual(snap.journal.map(j => j.id), ['j2']);
});

test('사건 보드: 키 없으면 공개 목록을 불러오고 처리는 화면 안(local)에서만', () => {
  assert.match(router, /router\.get\('\/incidents\/public',run\(async\(_request,response\)=>\{response\.json\(publicIncidentSnapshot\(await incidents\.snapshot\(\)\)\);\}\)\);/);
  assert.ok(router.indexOf("router.get('/incidents/public'") < router.indexOf("router.use('/operator'") || !router.includes("'/operator/incidents/public'"), '공개 경로는 /operator 밖');
  assert.match(board, /fetch\('\/api\/incidents\/public'/);
  assert.match(board, /const viewer=mode==='live'&&source!=='operator',local=mode==='demo'\|\|viewer;/);
  assert.doesNotMatch(board, /if\(mode==='demo'\)\{const next=applyIncidentChange/);
  assert.match(board, /const authed=!!data&&mode==='live'&&source==='operator';/);
});

test('제보 검토: 키 없으면 가상 제보 체험을 먼저 보여 준다', () => {
  assert.match(ops, /\{!data&&!resources&&<section className="workspace-card operations-trial">[\s\S]*<ControlReviews region="거제시"\/>/);
});
