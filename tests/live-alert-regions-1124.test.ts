import test from 'node:test';
import assert from 'node:assert/strict';
import { liveAlertRegions } from '../src/control/liveAlertRegions';
import { queryRegions } from '../src/domain/nationalRegions';
import type { LiveWarning, NationalObservation } from '../src/domain/nationalOverview';

const now = Date.parse('2026-08-10T10:00:00Z');
const w = (regionUpName: string, regionName: string, kind: string, level: string, command = '발표', sea = false): LiveWarning =>
  ({ regionUpName, regionName, kind, level, command, sea, issuedAt: '2026-08-10T09:00:00Z', effectiveAt: '', endNote: '' });
const district = (province: string, name: string) => queryRegions.find(r => r.province === province && r.district === name && !r.town)!;
const row = (province: string, name: string, rain: number | null, level: NationalObservation['level'] = '판단 보류'): NationalObservation =>
  ({ region: district(province, name), rain, observedAt: new Date(now - 10 * 60_000).toISOString(), synthetic: false, score: null, level });

test('호우특보 지역만 나오고 건조·강풍·풍랑·해제는 빠진다', () => {
  const got = liveAlertRegions([
    w('경상남도', '거제시', '호우', '주의'), w('강원특별자치도', '속초시평지', '건조', '주의'), w('경상북도', '포항시', '강풍', '주의'),
    w('남해동부앞바다', '거제시동부앞바다', '호우', '주의', '발표', true), w('경상남도', '통영시', '호우', '주의', '해제'),
  ], [], now);
  assert.deepEqual(got.map(g => [g.label, g.reason]), [['거제시', '호우주의보']]);
});

test('특보 구역 꼬리말("평지", "(…제외)")을 떼고 시·군으로 잇는다', () => {
  const got = liveAlertRegions([w('전라남도', '신안군(흑산면제외)', '호우', '경보'), w('강릉시', '강릉시평지', '호우', '주의')], [], now);
  assert.deepEqual(got.map(g => g.label).sort(), ['강릉시', '신안군'].sort());
  assert.equal(got[0].reason, '호우경보', '경보가 먼저');
});

test('특보가 없어도 60분 30mm 이상이거나 주의 이상이면 나온다, 그 아래는 빠진다', () => {
  const got = liveAlertRegions([], [row('경상남도', '거제시', 31), row('경상남도', '통영시', 29), row('부산광역시', '동구', 5, '주의')], now);
  assert.deepEqual(got.map(g => [g.label, g.reason]), [['부산 동구', '침수 주의'], ['거제시', '60분 31mm']]);
});

test('오래된 관측·시연 자료는 쓰지 않는다', () => {
  const old = { ...row('경상남도', '거제시', 50), observedAt: new Date(now - 3 * 3600_000).toISOString() };
  const fake = { ...row('경상남도', '통영시', 50), synthetic: true };
  assert.deepEqual(liveAlertRegions([], [old, fake], now), []);
});

test('같은 지역은 한 번만, 이유를 합친다', () => {
  const got = liveAlertRegions([w('경상남도', '거제시', '호우', '주의')], [row('경상남도', '거제시', 40)], now);
  assert.equal(got.length, 1); assert.equal(got[0].reason, '호우주의보 · 60분 40mm');
});
