// 11-30 Codex UI 상의: '자료 충족 55%'와 100점의 관계, 판단 보류 문구.
import test from 'node:test';
import assert from 'node:assert/strict';
import {calcNoteText} from '../src/control/ControlPanels';
import {controlSnapshot} from '../src/control/controlFixtures';

test('도로 통제 사례: 반영 근거와 평균, 하천 심각은 최소 단계', () => {
  const t = calcNoteText(controlSnapshot('도로 통제', 'geoje').aiAnalysis);
  assert.match(t, /가중치 합 55%/);
  assert.match(t, /평균 100점/);
  assert.match(t, /하천 '심각'/);
});

test('호우주의보 사례: 판단 보류면 점수를 내지 않는다고 말한다', () => {
  const t = calcNoteText(controlSnapshot('호우주의보', 'geoje').aiAnalysis);
  assert.match(t, /판단을 보류/);
  assert.doesNotMatch(t, /평균 \d+점/);
});
