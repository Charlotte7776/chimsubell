import test from 'node:test';
import assert from 'node:assert/strict';
import { hazardBrief } from '../src/domain/hazardBrief';
import { timeText } from '../src/domain/hazardCard';

test('카드 시간: 최근은 "N분 전", 장기 통제는 시작 날짜', () => {
  const now = Date.parse('2026-11-24T11:00:00Z');
  assert.equal(timeText('2026-11-24T10:35:00Z', undefined, now), '25분 전 발생');
  assert.equal(timeText('2024-10-25T01:00:00Z', undefined, now), '2024.10.25부터');
  assert.equal(timeText(undefined, '2026-11-24T14:00:00Z', now), '23:00까지');
});

test('위험지도 카드 한 줄: 원문의 원인·통제 정도·방향만 뽑는다', () => {
  const a = hazardBrief({ type: '통제', name: '경인로', description: '[공사] 경인로 영등포고가차도 에서 영등포고가차도 방향 1차로 도로공사 [공사/통제] 영등포로터리 구조개선공사/ 장소: 영등포로터리/ 영등포고가차도 철거관련으로 부분통제 서울청' });
  assert.deepEqual([a.cause, a.title, a.where, a.flood], ['공사', '경인로 · 1차로 통제', '영등포고가차도 방향', false]);
  const b = hazardBrief({ type: '지하차도', name: '국회대로', description: '[공사] 국회대로 목동9137 양방향 전체차로 지하 시설 작업 경인1지하차도 폐쇄 지하차도 전면통제' });
  assert.equal(b.title, '국회대로 · 지하차도 통행 금지'); assert.equal(b.cause, '공사');
  const c = hazardBrief({ type: '통제', name: '국회대로', description: '[통제] 국회대로 국회의사당앞교차로 2,3,4차로 행사 [무대설치/통제] 하위3개차로 통제중 서울청' });
  assert.equal(c.cause, '행사'); assert.equal(c.effect, '2,3,4차로 통제');
  const d = hazardBrief({ type: '침수', name: '고현천 하상도로', description: '하상도로 침수로 전면통제' });
  assert.equal(d.cause, '침수'); assert.equal(d.flood, true); assert.equal(d.effect, '전면 통제');
  const e = hazardBrief({ type: '통제', name: '동부간선', description: '[공사] 집중호우로 하천 수위 상승 동부간선도로 전면통제' });
  assert.equal(e.cause, '침수'); assert.equal(e.flood, true);
});
