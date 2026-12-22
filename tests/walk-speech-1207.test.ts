// 12-07 위원 B(시각장애인 경로) → 도보 검사 결과 소리로 읽기, 관제 "지금 할 일"에 AI 확인 필요 한 줄. 자료는 모두 시험용 합성 값.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { walkSpeechParts, WALK_SPEECH_LIMITS, WALK_WATCH } from '../src/domain/walkSpeech';
import { opinionTodo } from '../src/domain/riskOpinion';

const base = { status: 'caution' as const, title: '주의 구간이 있어요', distanceM: 1240, minutes: 18, findings: [] as any[] };

test('경로 소리: 시간·거리 → 우회 → 계단 → 위험 구간 순서, 기호는 쉼표로', () => {
  const parts = walkSpeechParts({ ...base, status: 'blocked', stairFree: true,
    findings: [{ kind: 'hazard', level: 'block', text: '시험천 하상도로 침수 구간과 겹침' }, { kind: 'underground', level: 'caution', text: '지하보도 통과 (시험 지하보도) · 강한 비에서는 피하세요' }, { kind: 'stairs', level: 'caution', text: '계단 구간 · 현장 확인 필요' }],
    detour: { avoided: ['시험천 하상도로'], extraM: 320, turns: ['시험로를 따라 직진', '시험교 앞에서 우회전'] } });
  const text = parts.map(p => p.text);
  assert.match(text[0], /걸어서 약 18분, 1\.2킬로미터/);
  assert.match(text[1], /피해 돌아가는 길.*시험천 하상도로.*320미터 더/);
  assert.equal(text[2], '계단 없는 길을 찾았지만 계단 구간이 남아 있어요.');
  assert.equal(text[3], '위험 1. 시험천 하상도로 침수 구간과 겹침.');
  assert.equal(text[4], '주의 2. 지하보도 통과 시험 지하보도, 강한 비에서는 피하세요.');
  assert.match(text.at(-3)!, /돌아가는 길 안내\. 1\. 시험로를 따라 직진\. 2\. 시험교 앞에서 우회전\./);
  assert.match(text.at(-2)!, /높은 곳으로 먼저 이동/);
  // 12-07 Codex 점검: 음성 엔진이 없는 폰도 들을 수 있게 마지막은 녹음 있는 문장
  assert.deepEqual(parts.at(-1), WALK_WATCH);
  assert.ok(parts.slice(0, -1).every(p => p.id === null) && parts.every(p => !/[·()⛔⚠️]/.test(p.text)));
});

test('경로 소리: 위험 없음도 말하고, 많으면 4곳만 읽고 나머지는 화면으로', () => {
  assert.match(walkSpeechParts({ ...base, status: 'checked' }).map(p => p.text).join(' '), /찾지 못했어요/);
  const many = walkSpeechParts({ ...base, findings: Array.from({ length: 6 }, (_, i) => ({ kind: 'bridge', level: 'info', text: `교량 ${i}` })) });
  assert.equal(many.filter(p => /^참고 \d/.test(p.text)).length, WALK_SPEECH_LIMITS.findings);
  assert.match(many.at(-2)!.text, /2곳이 더 있어요/);
  assert.equal(walkSpeechParts({ ...base, status: 'checked' }).some(p => p.id), false, '위험 없음이면 녹음 행동 문장 없음');
  // 우회 길인데 확인 못 함이면 "위험 구간을 피해"라고 하지 않는다
  const unv = walkSpeechParts({ ...base, status: 'unverified', detour: { avoided: ['시험로 통제'], extraM: 0, turns: [] } }).map(p => p.text).join(' ');
  assert.match(unv, /막힌 구간을 피한 길이지만, 다른 위험은 확인하지 못했어요/);
  const audio = JSON.parse(readFileSync(resolve('public/audio/manifest.json'), 'utf8')).clips as string[];
  assert.ok(audio.includes(WALK_WATCH.id!));
});

test('지금 할 일: AI 확인 필요면 맨 위 긴급, 담당자가 올려 두면 그 단계, 아니면 없음', () => {
  assert.deepEqual(opinionTodo({ tone: 'check', rule: '판단 보류', ai: '위험' }), { label: 'AI 의견 확인 필요', value: 'AI 위험', detail: "규칙 '판단 보류' · AI 의견 카드에서 근거 확인 · 필요하면 단계 올리기", tone: 'urgent' });
  assert.equal(opinionTodo({ tone: 'agree', rule: '경계', ai: '경계' }), null);
  assert.equal(opinionTodo({ tone: 'none', rule: '판단 보류' }), null);
  assert.equal(opinionTodo(null), null);
  const raised = opinionTodo({ tone: 'check', rule: '판단 보류', ai: '위험', override: { level: '위험', expiresAt: '2026-12-07T09:00:00Z' } });
  assert.equal(raised?.label, '담당자 확인 단계'); assert.equal(raised?.tone, 'urgent');
  assert.equal(opinionTodo({ tone: 'none', rule: '낮음', override: { level: '주의', expiresAt: '2026-12-07T09:00:00Z' } })?.tone, 'warn'); assert.match(raised!.detail, /까지 · 시민 앱에 표시 중/);
});

test('화면 연결: 도보 결과는 장애인 모드에서 소리 버튼(자동 읽기면 자동), 관제 두 화면 지금 할 일에 AI 줄', () => {
  const walk = readFileSync(resolve('src/components/WalkRouteCheck.tsx'), 'utf8');
  assert.match(walk, /a11y\.on && <div className="standard-speech walk-check-speech"><SeniorSpeechButton auto=\{voiceGuide\} parts=\{walkSpeechParts\(r\)\} \/>/);
  for (const file of ['src/Dashboard.tsx', 'src/control/ControlDemo.tsx']) {
    const src = readFileSync(resolve(file), 'utf8');
    assert.match(src, /id:'ai-opinion',\.\.\.aiTodo,onClick:focusOpinionCard/); assert.match(src, /onOpinion=\{setAiStatus\}/);
  }
});
