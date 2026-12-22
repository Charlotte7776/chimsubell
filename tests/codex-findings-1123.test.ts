// 11-23 Codex 오류 점검에서 나온 결함 회귀 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWalkRoute } from '../src/domain/walkRouteCheck';
import { patrolSummary } from '../src/domain/cctvPatrol';
import { easyProblem } from '../src/domain/easyAlert';
import { feedChips } from '../src/control/FeedWatchBar';

const A = { lat: 34.8806, lng: 128.6211 }, B = { lat: 34.8806, lng: 128.6241 };
test('도보: 침수 예상 구역을 20m만 스쳐도 주의', () => {
  const route = { legs: [{ name: '', distanceM: 274, path: [A, B] }], turns: [], totalDistanceM: 274, totalTimeS: 240 };
  const c = checkWalkRoute(route, { hazards: [], severeRain: false, hazardsFresh: true, flood: (_l, lng) => ({ inZone: lng > 128.62385 }) });
  assert.ok(c.floodZoneM > 0 && c.floodZoneM < 30, String(c.floodZoneM));
  assert.equal(c.status, 'caution');
});

const r = (water: string, stage: number | null = 0) => ({ stage, stageLabel: '', water, road: '', basis: '', note: '' });
test('순찰: 판단 어려움은 "물 안 보임"으로 세지 않는다', () => {
  assert.doesNotMatch(patrolSummary([{ name: '고현3교', result: r('판단 어려움', null) }]), /모두 물 고임 안 보임/);
  assert.match(patrolSummary([{ name: '고현3교', result: r('판단 어려움', null) }, { name: '연초교', result: r('안 보임') }]), /판단 어려움 1대\(고현3교\) 직접 확인/);
  assert.match(patrolSummary([{ name: 'a', result: r('안 보임') }, { name: 'b', result: null }]), /판독 실패 1대/);
  assert.equal(patrolSummary([{ name: 'a', result: r('안 보임') }]), 'CCTV 1대 모두 물 고임 안 보임(제안)');
});

test('쉬운 말: 해제를 통제로, 통제를 해제로 뒤집으면 버린다', () => {
  const lift = '[거제시] 고현지하차도 통제가 해제되었습니다. 운행에 참고하세요.';
  assert.ok(easyProblem(lift, { ko: '고현지하차도에 들어가지 마세요.', en: '', act: '해제' }));
  assert.equal(easyProblem(lift, { ko: '고현지하차도 통제가 풀렸어요.', en: 'The Gohyeon underpass closure has been lifted.', act: '해제' }), null);
  const block = '[거제시] 호우로 고현지하차도 통행을 통제합니다.';
  assert.ok(easyProblem(block, { ko: '고현지하차도에 가지 마세요.', en: 'You may drive through the underpass.', act: '통제' }));
  assert.equal(easyProblem(block, { ko: '고현지하차도에 가지 마세요.', en: 'Do not enter the Gohyeon underpass.', act: '통제' }), null);
});

test('쉬운 말: 영어로 대피를 뒤집으면 버린다', () => {
  const evac = '[거제시] 고현천 범람 우려, 하천 주변 주민은 즉시 대피하시기 바랍니다.';
  assert.ok(easyProblem(evac, { ko: '고현천 근처에 계시면 바로 대피하세요.', en: 'Do not evacuate. Stay where you are.', act: '대피' }));
  assert.equal(easyProblem(evac, { ko: '고현천 근처에 계시면 바로 대피하세요.', en: 'Evacuate now if you are near Gohyeon Stream.', act: '대피' }), null);
});

test('재난문자: 호우특보 해제가 장소별 도로 통제를 지우지 않는다', async () => {
  const { relevantAlerts } = await import('../src/domain/alertRelevance');
  const now = Date.parse('2026-08-17T06:00:00Z');
  const block = { id: 'b', kind: '', text: '[거제시] 고현천 하상도로 침수로 차량 통제', issuedAt: '2026-08-17T04:00:00Z', places: [] } as any;
  const release = { id: 'r', kind: '', text: '[기상청] 거제시 호우주의보 해제', issuedAt: '2026-08-17T05:00:00Z', places: [] } as any;
  const r = relevantAlerts([block, release], undefined, '거제시', now);
  assert.ok(r.matches.some(m => m.message.id === 'b'));
});

test('수신 감시: 아직 조회 중이면 "전 자료 정상" 조건이 아니다', () => {
  const chips = feedChips(undefined, [{ id: 'weather', label: '강수', state: 'loading' }, { id: 'river', label: '수위', state: 'waiting' }]);
  assert.ok(chips.every(c => c.tone === 'wait'));
});
