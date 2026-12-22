// 11-24 웹·앱 '잘못된 위험 신호' 전수 점검(Claude 하위 점검 + Codex gpt-6-astra high) 반영 회귀 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isReleaseText } from '../src/domain/alertRelevance';
import { nonWeatherClosure } from '../src/domain/risk';
import { ruleMentions, matchShelter, provinceAliases } from '../src/server/shelterOpenings';
import { checkWalkRoute } from '../src/domain/walkRouteCheck';
import { patrolSummary } from '../src/domain/cctvPatrol';
import { clusterSignals } from '../src/domain/signalClusters';
import { liveAlertRegions } from '../src/control/liveAlertRegions';
import { sanitizePlaces } from '../src/server/alertPlaces';

test('해제 문장: 조건문·잔존 위험은 해제가 아니다', () => {
  assert.equal(isReleaseText('호우주의보가 해제되었습니다'), true);
  assert.equal(isReleaseText('호우특보 해제 시까지 하상도로 통제'), false);
  assert.equal(isReleaseText('호우경보 해제되었으나 하천 범람으로 즉시 대피 바랍니다'), false);
});

test('통제 해제 장소는 위험 핀으로 쓰지 않는다', () => {
  const text = '영월읍 팔괴터널 교통통제가 해제되어 정상 통행 가능';
  const p = sanitizePlaces(text, { places: [{ name: '팔괴터널', kind: '터널', action: '통제·금지', quote: '팔괴터널 교통통제가 해제되어' }] });
  assert.equal(p[0].action, '기타');
});

test("'하천 정비공사'·사고·결빙 통제는 침수 점수에서 제외, 하천 범람 통제는 유지", () => {
  assert.equal(nonWeatherClosure({ type: '통제', name: 'A', description: '[공사] 하천 정비공사로 부분통제' }), true);
  assert.equal(nonWeatherClosure({ type: '통제', name: 'B', description: '[사고] 차량화재로 터널 전면통제' }), true);
  assert.equal(nonWeatherClosure({ type: '통제', name: 'C', description: '도로 결빙으로 통제' }), true);
  assert.equal(nonWeatherClosure({ type: '통제', name: 'D', description: '하천 범람으로 하상도로 통제' }), false);
});

test('대피소 개방 규칙: 부정·예정은 건너뛰고, 시설별 상태를 따로 읽는다', () => {
  assert.deepEqual(ruleMentions('[거제시] 고현초등학교 대피소는 아직 개방하지 않았습니다.'), []);
  assert.deepEqual(ruleMentions('[거제시] 고현초등학교 대피소 내일 개방 예정입니다.'), []);
  const both = ruleMentions('[거제시] 장평주민센터 대피소 운영을 종료하고 고현초등학교 대피소를 개방합니다.').map(m => [m.name, m.state]);
  assert.deepEqual(both, [['장평주민센터', '운영종료'], ['고현초등학교', '개방']]);
});

test('대피소 연결: 다른 시·도의 같은 이름 시설에는 붙이지 않는다', () => {
  const list = [{ id: 'seoul', name: '중앙초등학교', address: '서울특별시 중구 세종대로 1' }, { id: 'busan', name: '중앙초등학교', address: '부산광역시 중구 중앙대로 2' }];
  assert.equal(matchShelter('중앙초등학교', list, ['중구'], ['부산광역시'])?.id, 'busan');
  assert.ok(provinceAliases('경상남도').includes('경남'));
});

test('도보 경로: 차로 공사는 참고(info), 강수 미수신이면 확인 보류', () => {
  const path = [{ lat: 37.5, lng: 126.9 }, { lat: 37.5005, lng: 126.9 }];
  const route = { legs: [{ name: 'a', distanceM: 55, path }], turns: [], totalDistanceM: 55, totalTimeS: 60 };
  const works = { id: 'w', type: '통제' as const, name: '경인로', lat: 37.5002, lng: 126.9, radius: 50, description: '[공사] 1차로 도로공사 부분통제' };
  const flood = () => ({ inZone: false, covered: true });
  const r = checkWalkRoute(route, { hazards: [works as never], severeRain: false, hazardsFresh: true, flood, rainKnown: true });
  assert.notEqual(r.status, 'blocked'); assert.equal(r.findings[0].level, 'info');
  assert.equal(checkWalkRoute(route, { hazards: [], severeRain: false, hazardsFresh: true, flood, rainKnown: false }).status, 'unverified');
});

test('CCTV 요약: 물은 안 보이고 통행만 어려우면 "물 보임"으로 세지 않는다', () => {
  const s = patrolSummary([{ name: '터널', result: { stage: 0, stageLabel: '0단계', water: '안 보임', road: '통행 어려워 보임', basis: '', note: '' } }]);
  assert.doesNotMatch(s, /물 보임 1대/); assert.match(s, /통행 어려움\(물 안 보임\) 1대/);
});

test('묶음 분석: 문자 1건의 장소 두 곳만으로는 묶음이 생기지 않는다', () => {
  const at = new Date().toISOString();
  const one = [{ id: 'alert:m1:A', kind: 'alert' as const, at, lat: 34.88, lng: 128.62, label: '통제·금지', text: 't' }, { id: 'alert:m1:B', kind: 'alert' as const, at, lat: 34.8805, lng: 128.6205, label: '통제·금지', text: 't' }];
  assert.equal(clusterSignals(one as never, Date.now()).length, 0);
});

test('실시간 지역: 예비특보·발효 전 특보는 넣지 않는다', () => {
  const now = Date.now(), w = (o: object) => ({ regionUpName: '경기도', regionName: '수원시', issuedAt: new Date(now).toISOString(), effectiveAt: new Date(now).toISOString(), kind: '호우', level: '주의', command: '발표', endNote: '', sea: false, ...o });
  assert.equal(liveAlertRegions([w({ level: '예비' })], [], now).length, 0);
  assert.equal(liveAlertRegions([w({ effectiveAt: new Date(now + 3 * 3600_000).toISOString() })], [], now).length, 0);
  assert.equal(liveAlertRegions([w({})], [], now).length, 4); // 수원시 특보는 네 구 모두(남은 과제 1)
});
