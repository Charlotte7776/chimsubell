// 11-29 심사 모의평가 지적: 재현 시점보다 늦게 온 문자를 '당시 문자'로 쓰지 않기, 사후 관측 강수를 '예보'라고 부르지 않기.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {REAL_CASE_MOMENTS,realCaseAlerts} from '../src/control/controlFixtures';
import {cleanFacts,ruleBrief,situationFacts} from '../src/domain/situationBrief';

test('실제 사례 재현: 각 시점의 대표 문자는 그 시각까지 발송된 것', () => {
  for (const [name, m] of Object.entries(REAL_CASE_MOMENTS)) {
    if (m.alert) assert.ok(Date.parse(m.alert.sentAt) <= Date.parse(m.at), `${name}: ${m.alert.sentAt} > ${m.at}`);
  }
  assert.ok(!realCaseAlerts('침수위험' as any).some(a => a.sentAt.includes('T01:21')), '01:10 화면에 01:21 문자');
  assert.ok(realCaseAlerts('침수위험' as any).some(a => a.sentAt.includes('T01:05')));
});

test('실제 사례 재현 점수는 당시 확보 가능한 자료만: 다음 1시간 사후 관측은 점수에서 뺀다', async () => {
  const {controlSnapshot} = await import('../src/control/controlFixtures');
  const road = controlSnapshot('도로 통제' as any).aiAnalysis as any;
  assert.equal(road.level, '위험'); assert.equal(road.score, 100); assert.equal(road.coverage, 55);
  const f = road.factors.find((x: any) => x.id === 'forecast');
  assert.ok(String(f.value).includes('사후 관측') && String(f.value).includes('점수 제외'));
  assert.equal((controlSnapshot('호우주의보' as any).aiAnalysis as any).level, '판단 보류');
  assert.equal(controlSnapshot('도로 통제' as any).weather.expectedRainfall1h, 116.8); // 화면 참고값은 그대로
});

test('사후 관측 강수 표시: forecastActual이면 규칙 요약·AI 입력 모두 예보라고 하지 않는다', () => {
  const risk = { level: '위험', score: 100 } as any;
  const f = situationFacts({ region: '거제시', synthetic: true, risk, weather: { currentRainfall: 86, expectedRainfall1h: 116.8 }, forecastActual: true });
  assert.equal(f.forecastActual, true);
  const line = ruleBrief(f).lines[0];
  assert.ok(line.includes('사후 관측') && !line.includes('예보'), line);
  assert.equal(cleanFacts(JSON.parse(JSON.stringify(f)))?.forecastActual, true);
  const plain = situationFacts({ region: '서울', synthetic: false, risk, weather: { currentRainfall: 10, expectedRainfall1h: 20 } });
  assert.equal(plain.forecastActual, undefined);
  assert.ok(ruleBrief(plain).lines[0].includes('예보'));
  assert.ok(readFileSync('src/server/situationBrief.ts', 'utf8').includes('forecastActual'));
});
