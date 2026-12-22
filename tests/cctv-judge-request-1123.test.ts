import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeRequest, judgeContent, needsReview, previousFrame, rememberFrame, sanitizeJudgement, CCTV_JUDGE_POLICY } from '../src/server/cctvJudge';
import { patrolAlert, patrolSummary } from '../src/domain/cctvPatrol';
import { cropRect, levelRange, stretchLevels } from '../src/control/cctvShots';
import { judgeBasis } from '../src/control/ShelterCctv';

// 11-23: 운영에서 output_config·system이 같은 줄 주석에 묻혀 지시문·JSON 형식 없이 호출되던 버그 재발 방지.
test('CCTV 판독 요청에 지시문·JSON 형식·충분한 max_tokens가 들어간다', () => {
  const r = judgeRequest([{ type: 'text', text: '지금 화면:' }]);
  assert.match(r.system, /CCTV 판독 도우미/);
  assert.equal(r.output_config.format.type, 'json_schema');
  assert.deepEqual([...r.output_config.format.schema.required], ['water', 'stage', 'basis', 'road', 'trend', 'note']); // 12-07 trend 추가
  assert.equal(r.output_config.effort, 'low');
  assert.ok(r.max_tokens >= 1000);
  assert.equal(r.messages[0].role, 'user');
  assert.equal(r.model, CCTV_JUDGE_POLICY.model);
  assert.doesNotMatch(r.system, /여러 화면이 함께/);
});

// 12-07 판독 상향(1~3번)
test('2단계 재판독 요청은 정밀 모델·더 긴 생각, 여러 화면이면 안내문이 붙는다', () => {
  const r = judgeRequest([{ type: 'text', text: 'x' }], true, { review: true, multi: true });
  assert.equal(r.model, CCTV_JUDGE_POLICY.reviewModel);
  assert.equal(r.output_config.effort, 'medium');
  assert.ok(r.max_tokens >= 4000);
  assert.match(r.system, /여러 화면이 함께/);
  assert.match(r.system, /적외선/);
});

test('보내는 순서: 평상시 → 직전 순찰 → 연속 화면 → 도로 확대 → 카메라', () => {
  const c = judgeContent('NOW', '[국도2호선] 거제', 'BASE', { frames: ['F2', 'F3', 'F4'], crop: 'CROP', previous: { base64: 'PREV', minutesAgo: 29.6 } });
  const seq = c.map(b => b.type === 'text' ? b.text : (b as { source: { data: string } }).source.data);
  assert.deepEqual(seq, ['평상시(마른 날) 화면:', 'BASE', '직전 순찰 화면(약 30분 전):', 'PREV', '지금 연속 화면 1/3:', 'NOW', '지금 연속 화면 2/3(약 1.5초 뒤):', 'F2', '지금 연속 화면 3/3(약 1.5초 뒤):', 'F3', '지금 화면의 도로 부분 확대:', 'CROP', '카메라: [국도2호선] 거제']);
  // 추가 화면 없으면 예전과 같은 한 장 판독
  const one = judgeContent('NOW', 'cam');
  assert.equal(one.length, 3);
  assert.equal((one[0] as { text: string }).text, '지금 화면(평상시 화면 없음):');
});

test('재판독 대상: 판단 어려움·물 보임만(물 안 보임 0단계는 1단계로 끝)', () => {
  const j = (o: object) => sanitizeJudgement({ basis: '연석', road: '통행 가능해 보임', note: '', water: '판단 어려움', trend: '비교 안 함', ...o });
  assert.equal(needsReview(j({ stage: '0' })), false);
  assert.equal(needsReview(j({ stage: '판단 어려움' })), true);
  assert.equal(needsReview(j({ stage: '1' })), true);
  assert.equal(needsReview(j({ stage: '판단 어려움', water: '보임' })), true);
  assert.equal(needsReview(null), false);
});

test('trend: 비교 안 함·엉뚱한 값은 빼고, 늘어남은 순찰 알림에 걸린다', () => {
  const base = { stage: '0', basis: '연석', road: '통행 가능해 보임', note: '', water: '안 보임' };
  assert.equal(sanitizeJudgement({ ...base, trend: '비교 안 함' })!.trend, undefined);
  assert.equal(sanitizeJudgement({ ...base, trend: '많아짐' })!.trend, undefined);
  const up = sanitizeJudgement({ ...base, trend: '늘어남' })!;
  assert.equal(up.trend, '늘어남');
  assert.equal(patrolAlert(up), true);
  assert.equal(patrolAlert(sanitizeJudgement({ ...base, trend: '변화 없음' })), false);
  assert.match(patrolSummary([{ name: '[국도] A', result: up }]), /물 보임 1대/);
});

test('직전 순찰 화면은 10~120분 사이만 쓰고, 10분 안 재판독은 덮지 않는다', () => {
  const t0 = 1_000_000_000_000, m = 60_000;
  rememberFrame('cam-t', 'A', t0);
  assert.equal(previousFrame('cam-t', t0 + 5 * m), null);
  rememberFrame('cam-t', 'B', t0 + 5 * m); // 무시
  assert.equal(previousFrame('cam-t', t0 + 30 * m)!.base64, 'A');
  assert.equal(previousFrame('cam-t', t0 + 121 * m), null);
  rememberFrame('cam-t', 'C', t0 + 30 * m);
  assert.equal(previousFrame('cam-t', t0 + 45 * m)!.base64, 'C');
  assert.equal(previousFrame('none', t0), null);
});

test('도로 확대 영역·밤 밝기 펴기', () => {
  assert.deepEqual(cropRect(1280, 720), { x: 0, y: 288, w: 1280, h: 432 });
  // 어두운 화면(30~90) → 0~255로 편다
  const lum = Array.from({ length: 1000 }, (_, i) => 30 + (i % 61));
  const r = levelRange(lum)!;
  assert.ok(r.lo <= 32 && r.hi >= 88);
  assert.equal(levelRange(Array.from({ length: 1000 }, (_, i) => i % 256)), null); // 이미 넓음
  const px = new Uint8ClampedArray(4 * 100);
  for (let i = 0; i < 100; i++) px.set([40 + (i % 41), 40 + (i % 41), 40 + (i % 41), 255], i * 4);
  assert.equal(stretchLevels(px), true);
  const vals = Array.from({ length: 100 }, (_, i) => px[i * 4]);
  assert.ok(Math.min(...vals) <= 5 && Math.max(...vals) >= 250);
  assert.equal(px[3], 255); // 투명도는 그대로
});

test('판독 경로만 본문 한도를 450KB로 넓힌다(다른 경로는 100KB 그대로)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(src, /cctvJson=express\.json\(\{limit:'450kb'\}\)/);
  assert.match(src, /p==='\/api\/operator\/cctv\/judge'\|\|p==='\/api\/demo\/cctv\/judge'\?cctvJson/);
  assert.match(src, /smallJson=express\.json\(\{limit:'100kb'\}\)/);
});

test('판독 근거 한 줄', () => {
  assert.equal(judgeBasis({ compared: true, frames: 3, crop: true, reviewed: true }), '평상시 화면과 비교 · 연속 화면 3장 · 도로 확대 · 애매해 정밀 모델로 다시 봄');
  assert.equal(judgeBasis({ compared: false }), '평상시 화면 없음 · 한 장');
});
