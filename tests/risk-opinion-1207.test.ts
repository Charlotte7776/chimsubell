// 12-07 관제 AI 의견. 자료는 모두 시험용 합성 값.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { situationFacts } from '../src/domain/situationBrief';
import { cleanOpinion, compareOpinion, opinionInput, opinionVerdict, signalChips, opinionBadge } from '../src/domain/riskOpinion';
import { riskOpinion, opinionPrompt } from '../src/server/riskOpinion';

const facts = situationFacts({
  region: '시험 지역', synthetic: true,
  risk: { score: 72, reason: '', level: '경계' },
  weather: { currentRainfall: 35, expectedRainfall1h: 40, riverLevel: 2.1, riverLevelStatus: '주의' }, riverStation: '시험교',
  alerts: [{ text: '[시험시] 하천 범람 우려' }], clusters: ['시험천 주변 제보 3건'], shelters: [{ operation: '개방' }],
});

test('AI 입력에는 규칙 단계·점수를 넣지 않는다(끌려가지 않게)', () => {
  const input = opinionInput(facts) as Record<string, unknown>;
  assert.equal('level' in input, false); assert.equal('score' in input, false);
  assert.equal(input.rainNow, 35);
  const prompt = opinionPrompt(facts);
  assert.doesNotMatch(prompt, /"level":"경계"|"score":72/);
});

test('AI 답 검사: 정한 4단계만, 근거·지켜볼 것 필수, 판정·지시 말투는 버린다', () => {
  assert.deepEqual(cleanOpinion({ level: '위험', reasons: ['시간당 35mm 비와 하천 주의 수위가 겹침'], watch: '시험천 수위 확인' }), { level: '위험', signals: ['rain', 'river'], reasons: ['시간당 35mm 비와 하천 주의 수위가 겹침'], watch: '시험천 수위 확인', source: 'ai' });
  assert.deepEqual(cleanOpinion({ level: '주의', signals: ['rain', 'rain', 'weather', 'river'], reasons: ['근거 하나'], watch: '수위 확인' })?.signals, ['rain', 'river'], '정한 종류만, 중복 제거');
  assert.equal(cleanOpinion({ level: '판단 보류', reasons: ['근거 하나'], watch: '확인' }), null);
  assert.equal(cleanOpinion({ level: '매우 위험', reasons: ['근거 하나'], watch: '확인' }), null);
  assert.equal(cleanOpinion({ level: '주의', reasons: [], watch: '수위 확인' }), null);
  assert.equal(cleanOpinion({ level: '낮음', reasons: ['비가 없어 안전합니다'], watch: '수위 확인' }), null);
  assert.equal(cleanOpinion({ level: '위험', reasons: ['하천 넘침 제보 다수'], watch: '주민은 대피하세요' }), null);
  assert.equal(cleanOpinion('nope'), null);
  const many = cleanOpinion({ level: '주의', reasons: ['근거 하나', '근거 둘', '근거 셋', '근거 넷'], watch: '수위 확인' });
  assert.equal(many?.reasons.length, 3);
});

test('규칙과 비교: 같으면 일치, AI가 높으면 확인 필요, 낮으면 참고, 규칙 보류면 비교 안 함', () => {
  assert.equal(compareOpinion('경계', '경계'), 'agree');
  assert.equal(compareOpinion('주의', '위험'), 'ai-higher');
  assert.equal(compareOpinion('경계', '낮음'), 'ai-lower');
  assert.equal(compareOpinion('판단 보류', '위험'), 'unknown');
  assert.equal(opinionVerdict('ai-higher', '주의', '위험').tone, 'check');
  assert.match(opinionVerdict('ai-higher', '주의', '위험').text, /공식 단계는 '주의' 유지/);
  assert.equal(opinionVerdict('ai-lower', '경계', '낮음').tone, 'note');
  assert.equal(opinionVerdict('agree', '경계', '경계').tone, 'agree');
  // 규칙이 자료 부족(판단 보류)인데 AI가 주의 이상이면 확인 필요, 낮음이면 참고만
  assert.equal(opinionVerdict('unknown', '판단 보류', '경계').tone, 'check');
  assert.match(opinionVerdict('unknown', '판단 보류', '경계').text, /자료 부족/);
  assert.equal(opinionVerdict('unknown', '판단 보류', '낮음').tone, 'none');
});

test('아이콘 칩 수치는 AI 글이 아니라 입력 자료에서, 자료가 없는 신호는 칩을 만들지 않는다', () => {
  assert.deepEqual(signalChips(facts, ['rain', 'river', 'alert', 'report', 'cctv']), [
    { key: 'rain', label: '35mm' }, { key: 'river', label: '2.1m 주의' }, { key: 'alert', label: '1건' }, { key: 'report', label: '1곳' },
  ]);
  assert.equal(opinionBadge('agree', '경계').mark, '=');
  assert.equal(opinionBadge('ai-higher', '위험').text, '확인 필요');
  assert.equal(opinionBadge('unknown', '경계').tone, 'check');
  assert.equal(opinionBadge('unknown', '낮음').tone, 'none');
});

test('키가 없으면 AI를 부르지 않고 의견 없음(화면은 규칙 판단만)', async () => {
  const saved = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { const r = await riskOpinion(facts); assert.equal(r.opinion, null); assert.match(r.reason ?? '', /규칙 판단만/); }
  finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});

test('관제 두 화면에 붙고, 공개 경로는 같은 화면 확인을 거친다', () => {
  assert.match(readFileSync(resolve('src/control/SituationBriefCard.tsx'), 'utf8'), /<RiskOpinionCard facts=\{facts\} point=\{point\} onStatus=\{onOpinion\}\/>/);
  const router = readFileSync(resolve('src/server/operationsRouter.ts'), 'utf8');
  assert.ok(router.indexOf("router.post('/risk-opinion'") > router.indexOf('const run ='));
  assert.ok(router.indexOf('X-RainPath-Action') < router.indexOf("router.post('/risk-opinion'"));
  const card = readFileSync(resolve('src/control/RiskOpinionCard.tsx'), 'utf8');
  assert.match(card, /'X-RainPath-Action': '1'/);
  assert.match(card, /확정은 담당자/);
  assert.match(card, /sr-only/, '기호·모양 대신 화면 읽기용 문장이 있어야 한다');
});

test('AI 의견: 근거에 나온 영문 입력 항목 이름은 한국어로, 신호를 안 골랐으면 근거 문장에서 찾는다 (12-07 운영 실측)', () => {
  const o = cleanOpinion({ level: '위험', signals: [], reasons: ['rainNow 66mm, forecast1h 58mm로 강한 비가 이어짐', '시험천 수위 4.2m, 상태 경계'], watch: 'floodZone 주변 제보 확인' });
  assert.ok(o);
  assert.equal(o!.reasons[0], '현재 강수 66mm, 1시간 예보 58mm로 강한 비가 이어짐');
  assert.equal(o!.watch, '침수 예상 구역 주변 제보 확인');
  assert.deepEqual(o!.signals, ['rain', 'river']);
  assert.ok(![...o!.reasons, o!.watch].some(t => /[A-Za-z]{4,}\d*h?\b/.test(t.replace(/CCTV/g, ''))));
  // AI가 고른 신호가 있으면 그대로 둔다
  assert.deepEqual(cleanOpinion({ level: '주의', signals: ['alert'], reasons: ['현재 강수 20mm 안팎'], watch: '하천 수위 확인' })!.signals, ['alert']);
  assert.match(readFileSync(resolve('src/server/riskOpinion.ts'), 'utf8'), /입력 항목 이름\(영문\)을 쓰지 말고/);
});
