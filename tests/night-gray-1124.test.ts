import test from 'node:test';
import assert from 'node:assert/strict';
import { meanChroma, isGrayChroma } from '../src/control/frameColor';
import { sanitizeJudgement, judgeRequest, IR_ADDENDUM } from '../src/server/cctvJudge';

const px = (rgb: [number, number, number][]) => rgb.flatMap(([r, g, b]) => [r, g, b, 255]);

test('흑백 화면은 색 차이가 거의 없어 흑백으로, 컬러 화면은 컬러로 본다', () => {
  const gray = px(Array.from({ length: 200 }, (_, i) => { const v = (i * 13) % 256; return [v, v + 1, v] as [number, number, number]; }));
  const color = px(Array.from({ length: 200 }, (_, i) => [200, 80 + (i % 40), 30] as [number, number, number]));
  assert.ok(isGrayChroma(meanChroma(gray, 1)));
  assert.equal(isGrayChroma(meanChroma(color, 1)), false);
});

const raw = (water: string, stage: string, basis = '차선·노면 표시') => ({ water, stage, basis, road: '판단 어려움', note: '야간 흑백' });

test('밤 흑백 화면의 "물 안 보임"은 "판단 어려움(담당자 확인)"으로 바꾼다', () => {
  const j = sanitizeJudgement(raw('안 보임', '0'), false, true)!;
  assert.equal(j.water, '판단 어려움'); assert.equal(j.stage, null);
  assert.match(j.stageLabel, /밤 흑백.*담당자 확인/); assert.equal(j.gray, true);
});

test('밤 흑백이어도 "물 보임"은 그대로 살린다', () => {
  const j = sanitizeJudgement(raw('보임', '1'), false, true)!;
  assert.equal(j.water, '보임'); assert.equal(j.stage, 1);
});

test('컬러(낮) 화면은 기존 판독 그대로', () => {
  const j = sanitizeJudgement(raw('안 보임', '0'), false, false)!;
  assert.equal(j.water, '안 보임'); assert.equal(j.stage, 0); assert.equal(j.gray, undefined);
});

test('흑백일 때만 적외선 안내를 지시문에 붙인다', () => {
  assert.ok(judgeRequest([], true).system.includes(IR_ADDENDUM));
  assert.equal(judgeRequest([], false).system.includes('적외선(흑백)'), false);
});
