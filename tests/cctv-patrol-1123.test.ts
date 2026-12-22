import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { patrolOrder, patrolTriggered, patrolAlert, patrolSummary, PATROL_POLICY } from '../src/domain/cctvPatrol';
import { ruleBrief, cleanFacts, situationFacts } from '../src/domain/situationBrief';

test('순찰 순서: 침수 예상 구역 안 먼저, 그다음 가까운 순, 최대 6대', () => {
  const cams = Array.from({ length: 9 }, (_, i) => ({ id: String(i), distanceKm: i * 0.3, inFloodZone: i === 7 || i === 8 }));
  const order = patrolOrder(cams);
  assert.equal(order.length, PATROL_POLICY.maxCameras);
  assert.deepEqual(order.slice(0, 2).map(c => c.id), ['7', '8']);
  assert.deepEqual(order.slice(2).map(c => c.id), ['0', '1', '2', '3']);
});

test('자동 순찰 조건: 주의 이상 또는 호우·침수 문자, 평상시는 수동', () => {
  assert.equal(patrolTriggered('낮음'), false);
  assert.equal(patrolTriggered('주의'), true); assert.equal(patrolTriggered('위험'), true);
  assert.equal(patrolTriggered('낮음', ['[거제시] 고현천 범람 우려']), true);
  assert.equal(patrolTriggered('판단 보류', ['오늘 폭염 주의']), false);
});

test('알림 판정과 요약', () => {
  const dry = { stage: 0, stageLabel: '0단계 · 물 없음', water: '안 보임', road: '통행 가능해 보임', basis: '기준 물체 없음', note: '' };
  const wet = { ...dry, stage: 2, stageLabel: '2단계 · 연석 높이까지', water: '보임', basis: '연석' };
  const seen = { ...dry, stage: null, stageLabel: '물 보임 · 깊이 판단 어려움', water: '보임' };
  assert.equal(patrolAlert(dry), false); assert.equal(patrolAlert(wet), true); assert.equal(patrolAlert(seen), true); assert.equal(patrolAlert(null), false);
  assert.equal(patrolSummary([{ name: '[국도14] 거제 고현3교', result: dry }]), 'CCTV 1대 모두 물 고임 안 보임(제안)');
  assert.match(patrolSummary([{ name: '[국도14] 거제 고현3교', result: wet }, { name: 'B', result: dry }, { name: 'C', result: null }]), /^CCTV 2대 중 물 보임 1대\(거제 고현3교\)/);
});

test('순찰 결과가 상황 요약 입력·규칙 요약에 들어간다', () => {
  const f = situationFacts({ region: '거제시', synthetic: true, risk: { score: 80, reason: '', level: '경계' }, weather: {}, cctv: 'CCTV 3대 중 물 보임 1대(고현3교)' });
  assert.equal(f.cctv, 'CCTV 3대 중 물 보임 1대(고현3교)');
  assert.equal(cleanFacts(f)!.cctv, f.cctv);
  assert.match(ruleBrief(f).lines[2], /CCTV 3대 중 물 보임 1대/);
});

test('관제 화면 두 곳에 순찰 패널, 시민 앱에는 없음', () => {
  assert.match(readFileSync(resolve('src/Dashboard.tsx'), 'utf8'), /<CctvPatrolPanel /);
  assert.match(readFileSync(resolve('src/control/ControlDemo.tsx'), 'utf8'), /<CctvPatrolPanel /);
  assert.doesNotMatch(readFileSync(resolve('src/App.tsx'), 'utf8'), /CctvPatrolPanel/);
});
