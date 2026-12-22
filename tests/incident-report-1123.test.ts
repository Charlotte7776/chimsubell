import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { incidentFacts, ruleIncidentReport, cleanDemoIncident } from '../src/domain/incidentReport';
import { draftIncidentReport } from '../src/server/incidentReportDraft';
import type { Incident, JournalEntry } from '../src/domain/incidentRules';

const incident: Incident = {
  id: 'inc-1', key: 'k', source: 'report', severity: 'high', title: '고현천 하상도로 침수 제보', regionName: '경남 거제시', evidence: '시민 제보 3건 · 사진 2장',
  observedAt: '2026-11-23T05:10:00Z', createdAt: '2026-11-23T05:12:00Z', updatedAt: '2026-11-23T06:00:00Z', state: 'closed', assignee: '김담당', synthetic: false,
  history: [
    { at: '2026-11-23T05:12:00Z', actor: '김담당', note: '접수', state: 'new' },
    { at: '2026-11-23T05:20:00Z', actor: '김담당', note: 'CCTV로 물 고임 확인, 도로과에 통제 요청', state: 'requested' },
    { at: '2026-11-23T06:00:00Z', actor: '이처리', note: '물 빠짐 확인, 통제 해제', state: 'closed' },
  ],
};
const journal: JournalEntry[] = [
  { id: 'j1', at: '2026-11-23T05:25:00Z', actor: '김담당', kind: 'manual', text: '도로과 회신: 하상도로 진입 통제', incidentId: 'inc-1' },
  { id: 'j2', at: '2026-11-23T05:30:00Z', actor: '박', kind: 'manual', text: '다른 사건 기록', incidentId: 'other' },
];

test('사실 목록: 이름은 빼고, 이 사건 일지만, 종료 시각 포함', () => {
  const f = incidentFacts({ incident, journal });
  assert.doesNotMatch(f, /김담당|이처리|박/);
  assert.match(f, /도로과 회신/); assert.doesNotMatch(f, /다른 사건 기록/);
  assert.match(f, /종료: 11-23 15:00/); assert.match(f, /CCTV로 물 고임 확인/);
});

test('규칙 초안: 종료 보고 제목·6개 항목·유의사항', () => {
  const r = ruleIncidentReport({ incident, journal });
  assert.match(r, /^\[사건 종료 보고\] 경남 거제시 · 고현천 하상도로 침수 제보/);
  for (const h of ['1. 사건 개요', '2. 경과', '3. 조치 내용', '4. 결과', '5. 남은 과제', '6. 유의사항']) assert.ok(r.includes(h), h);
  assert.match(r, /침수 확정·공식 경보가 아닙니다/);
  assert.match(ruleIncidentReport({ incident: { ...incident, state: 'checking' }, journal }), /^\[사건 중간 보고\]/);
});

test('시연 경로 입력: 합성 사건만, 이름 제거, 길이·상태 정리', () => {
  assert.equal(cleanDemoIncident({ incident }), null, '합성(synthetic) 아니면 거절');
  const c = cleanDemoIncident({ incident: { ...incident, synthetic: true, state: 'weird', title: 'x'.repeat(500) }, journal: [{ text: '메모', kind: 'manual' }] })!;
  assert.equal(c.incident.state, 'checking'); assert.ok(c.incident.title.length <= 120);
  assert.ok(c.incident.history.every(h => h.actor === '')); assert.equal(c.journal[0].incidentId, c.incident.id);
});

test('키가 없으면 규칙 초안', async () => {
  const saved = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { const r = await draftIncidentReport({ incident, journal }); assert.equal(r.source, 'rule'); assert.match(r.draft, /사건 종료 보고/); }
  finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});

test('사건 보드에 보고서 초안 버튼, 운영·시연 경로 모두 연결', () => {
  const board = readFileSync(resolve('src/control/IncidentBoard.tsx'), 'utf8');
  assert.match(board, /사건 종료 보고서 초안/); assert.match(board, /\/api\/demo\/incident-report-draft/); assert.match(board, /\/report-draft`/);
  const router = readFileSync(resolve('src/server/operationsRouter.ts'), 'utf8');
  assert.match(router, /'\/operator\/incidents\/:id\/report-draft'/); assert.match(router, /'\/demo\/incident-report-draft'/);
});
