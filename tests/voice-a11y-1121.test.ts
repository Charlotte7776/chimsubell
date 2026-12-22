import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seniorSpeechScript } from '../src/domain/seniorSpeech';
import { vibrationLevel, VIBRATION_PATTERNS } from '../src/domain/levelVibration';

// 11-21 장애인 모드: 11/19 이후 새 카드(2단계 판단·추천 대피소·확인된 위험 구간)도 읽고, 단계별 진동을 구분한다.
const texts = (level: string, opts = {}) => seniorSpeechScript(level, '거제시', opts).map(p => p.text);

test('new cards are read in order: stage, alert check, action, confirmed zone, top shelter, hint', () => {
  const t = texts('위험', { alert: '통제 장소·지하차도를 피하세요.', confirmed: true, shelter: { name: '거제반다비체육센터', km: 0.24 } });
  assert.deepEqual(t.slice(1), [
    '지금 우리 동네는 위험합니다.',
    '내 지역 재난문자를 확인했습니다. 통제 장소·지하차도를 피하세요.',
    '하천과 지하차도, 낮은 곳에 가까이 가지 마세요. 대피하라는 안내가 오면 바로 대피소로 이동하세요.',
    '주변에 관제 담당자가 확인한 위험 구간이 있습니다. 위험지도에서 확인하세요.',
    '추천 대피소 첫 번째는 거제반다비체육센터, 200미터입니다. 개방 여부는 현장 안내를 따르세요.',
    '대피소는 화면 아래 대피시설 확인하기 버튼을 누르면 볼 수 있습니다.',
    '위급하면 119에 전화하세요.',
  ]);
});

test('distance wording and missing distance', () => {
  assert.match(texts('낮음', { shelter: { name: 'A', km: 1.26 } }).join(' '), /A, 1\.3킬로미터입니다/);
  assert.match(texts('낮음', { shelter: { name: 'A', km: 0.03 } }).join(' '), /A, 100미터입니다/);
  assert.match(texts('낮음', { shelter: { name: 'A', km: null } }).join(' '), /첫 번째는 A입니다/);
});

test('extras are not read in synthetic demo and old calls are unchanged', () => {
  const demo = texts('위험', { synthetic: true, alert: 'x', confirmed: true, shelter: { name: 'A', km: 1 } }).join(' ');
  assert.doesNotMatch(demo, /재난문자를 확인했습니다|관제 담당자|추천 대피소/);
  assert.equal(seniorSpeechScript('주의', '거제시').length, 4);
});

test('vibration: low 1, caution 2, danger/warning 3 long, pending none', () => {
  assert.equal(vibrationLevel('낮음'), 'low'); assert.equal(vibrationLevel('주의'), 'caution');
  assert.equal(vibrationLevel('위험'), 'danger'); assert.equal(vibrationLevel('경계'), 'danger');
  for (const l of ['판단 보류', undefined, null, '']) assert.equal(vibrationLevel(l), null);
  const pulses = (p: number[]) => p.filter((_, i) => i % 2 === 0).length;
  assert.equal(pulses(VIBRATION_PATTERNS.low), 1); assert.equal(pulses(VIBRATION_PATTERNS.caution), 2); assert.equal(pulses(VIBRATION_PATTERNS.danger), 3);
  assert.ok(VIBRATION_PATTERNS.danger[0] > VIBRATION_PATTERNS.caution[0] * 3, '위험은 길게');
});
