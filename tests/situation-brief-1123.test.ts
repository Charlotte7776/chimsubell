import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { situationFacts, cleanFacts, ruleBrief, cleanBrief } from '../src/domain/situationBrief';
import { summarizeSituation, situationPrompt } from '../src/server/situationBrief';

const facts = situationFacts({
  region: '경남 거제시', synthetic: false,
  risk: { score: 72, reason: '', level: '경계', floodZone: { depthLabel: '0.5m 미만', kinds: ['도시침수'], raised: true, source: 'x' } },
  weather: { currentRainfall: 35, expectedRainfall1h: 40, riverLevel: 2.1, riverLevelStatus: '주의' }, riverStation: '독봉교',
  alerts: [{ text: '[거제시] 고현천 범람 우려, 저지대 주민은 대피하세요. 문의 055-000-0000' }, { text: 'b' }, { text: 'c' }, { text: 'd' }],
  clusters: ['고현천 주변 · 침수 제보 3건 · 30분 사이'], shelters: [{ operation: '개방' }, { operation: '침수' }, {}],
});

test('상황 자료: 개수 제한·대피소 집계·좌표 없음', () => {
  assert.equal(facts.alerts.length, 3); assert.equal(facts.shelters.total, 3); assert.equal(facts.shelters.closedOrFlooded, 1);
  assert.deepEqual(facts.floodZone, { depthLabel: '0.5m 미만', raised: true });
  assert.doesNotMatch(JSON.stringify(facts), /"lat"|"lng"/);
  assert.match(situationPrompt(facts), /1\. \[거제시\]/);
});

test('서버 입력 다듬기: 이상한 값은 버리고 길이를 자른다', () => {
  assert.equal(cleanFacts(null), null); assert.equal(cleanFacts({}), null);
  const c = cleanFacts({ ...facts, alerts: ['x'.repeat(500), 3, 'y'], shelters: { total: 1e9, closedOrFlooded: -5 }, score: 'NaN' })!;
  assert.equal(c.alerts.length, 2); assert.ok(c.alerts[0].length <= 90); assert.equal(c.shelters.total, 999); assert.equal(c.shelters.closedOrFlooded, 0); assert.equal(c.score, null);
});

test('규칙 요약: 입력 사실만, 3줄 + 확인할 것, 자료 없으면 "안전 뜻 아님"', () => {
  const r = ruleBrief(facts);
  assert.equal(r.source, 'rule'); assert.equal(r.lines.length, 3);
  assert.match(r.lines[0], /경계 72점/); assert.match(r.lines[1], /독봉교 수위 2\.1m/); assert.match(r.lines[1], /한 단계 올림/);
  assert.match(r.check, /제보 몰린 곳/);
  const empty = ruleBrief(cleanFacts({ region: '어딘가', level: '낮음' })!);
  assert.match(empty.lines[2], /안전 뜻 아님/);
});

test('AI 답 검사: 판정·지시 말투나 형식 오류면 규칙 요약으로 바꾼다', () => {
  assert.equal(cleanBrief({ lines: ['거제시 경계 · 비 35mm', '독봉교 주의 · 침수 예상 구역'], check: '고현천 주변 확인' }, facts).source, 'ai');
  assert.equal(cleanBrief({ lines: ['이 지역은 안전합니다', '비 없음'], check: '확인' }, facts).source, 'rule');
  assert.equal(cleanBrief({ lines: ['하천은 독봉교 1.36m로 안전 상태', '비 없음'], check: '확인' }, facts).source, 'rule', '운영에서 나온 표현');
  assert.equal(cleanFacts({ region: 'x', river: { level: 1, status: '안전' } })!.river!.status, '관심 기준 미만');
  assert.equal(cleanBrief({ lines: ['비 80mm 예보', '대피소 2곳 모두 사용 가능'], check: '확인' }, facts).source, 'rule', '개방 확인 전 "사용 가능" 금지');
  assert.equal(cleanBrief({ lines: ['한 줄'], check: '확인' }, facts).source, 'rule');
  assert.equal(cleanBrief('nope', facts).source, 'rule');
});

test('키가 없으면 AI를 부르지 않고 규칙 요약', async () => {
  const saved = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { assert.equal((await summarizeSituation(facts)).source, 'rule'); } finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});

test('관제 화면 두 곳에 카드, 공개 경로는 같은 화면 확인을 거친다', () => {
  assert.match(readFileSync(resolve('src/Dashboard.tsx'), 'utf8'), /<SituationBriefCard /);
  assert.match(readFileSync(resolve('src/control/ControlDemo.tsx'), 'utf8'), /<SituationBriefCard /);
  const router = readFileSync(resolve('src/server/operationsRouter.ts'), 'utf8');
  assert.ok(router.indexOf("router.post('/situation-brief'") > router.indexOf('const run ='), 'run 정의 뒤에 있어야 한다');
  assert.ok(router.indexOf("X-RainPath-Action") < router.indexOf("router.post('/situation-brief'"));
});
