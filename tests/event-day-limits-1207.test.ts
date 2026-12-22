import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventDay, eventLimit, EVENT_DAY } from '../src/server/limits';

// 12-07 사용자 요청: 12/15 행사 날만 한도를 올린다(한국 시각 하루).
const kst = (s: string) => Date.parse(s + '+09:00');

test('event day is 2026-12-15 in KST only', () => {
  assert.equal(EVENT_DAY, '2026-12-15');
  assert.equal(eventDay(kst('2026-12-14T23:59:59')), false);
  assert.equal(eventDay(kst('2026-12-15T00:00:00')), true);
  assert.equal(eventDay(kst('2026-12-15T23:59:59')), true);
  assert.equal(eventDay(kst('2026-12-16T00:00:00')), false);
});

test('eventLimit picks the raised number only on the event day', () => {
  assert.equal(eventLimit(60, 600, kst('2026-12-15T14:00:00')), 600);
  assert.equal(eventLimit(60, 600, kst('2026-12-07T14:00:00')), 60);
});

test('all raised caps are wired; report intake stays at 3', () => {
  const ops = readFileSync('src/server/operationsRouter.ts', 'utf8');
  for (const s of ['eventLimit(60,600)', 'eventLimit(20,150)', 'eventLimit(10,30)', 'clusterHour.count >= eventLimit(120,400)', 'demoHour.count >= eventLimit(120,400)', 'photoHour.count >= eventLimit(60,200)']) assert.ok(ops.includes(s), s);
  assert.match(ops, /intake \? 3 :/);
  assert.ok(readFileSync('server.ts', 'utf8').includes('eventLimit(12,120) : eventLimit(36,360)'));
  assert.ok(readFileSync('src/server/riskOpinion.ts', 'utf8').includes('eventLimit(OPINION_POLICY.hourlyCap, 300)'));
  assert.ok(readFileSync('src/server/situationBrief.ts', 'utf8').includes('eventLimit(SITUATION_POLICY.hourlyCap, 300)'));
});
