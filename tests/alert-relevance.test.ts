import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertCheck, floodRelated, kmBetween, relevantAlerts, ALERT_RELEVANCE_POLICY } from '../src/domain/alertRelevance';
import { assessRisk } from '../src/domain/risk';
import type { OfficialMessage } from '../src/server/officialAlerts';

const now = Date.parse('2026-08-17T03:00:00+09:00');
const gohyeon = { lat: 34.8806, lng: 128.6211 };
const at = (h: number) => new Date(now - h * 3600000).toISOString();
const msg = (id: string, h: number, kind: string, text: string, extra: Partial<OfficialMessage> = {}): OfficialMessage => ({ id, issuedAt: at(h), text, regions: ['경상남도 거제시'], step: '안전안내', kind, ...extra });
const calm = assessRisk({ weather: { ok: true, observedAt: at(0.2), currentRainfall: 3, forecastAt: new Date(now + 3000000).toISOString(), expectedRainfall1h: 2 }, river: { ok: false }, traffic: { ok: true, fetchedAt: new Date(now - 60000).toISOString(), items: [] } }, now);
const heavy = assessRisk({ weather: { ok: true, observedAt: at(0.2), currentRainfall: 60, forecastAt: new Date(now + 3000000).toISOString(), expectedRainfall1h: 55 }, river: { ok: false }, traffic: { ok: true, fetchedAt: new Date(now - 60000).toISOString(), items: [] } }, now);
const unknown = assessRisk({ weather: { ok: false }, river: { ok: false }, traffic: { ok: false } }, now);

test('policy values are the agreed 12 hours and 2 km', () => {
  assert.equal(ALERT_RELEVANCE_POLICY.windowHours, 12);
  assert.equal(ALERT_RELEVANCE_POLICY.nearKm, 2);
});

test('flood-related filter keeps rain/flood messages and drops heat, swimming and unrelated notices', () => {
  assert.ok(floodRelated({ kind: '호우', text: '거제시 호우경보 발효' }));
  assert.ok(floodRelated({ kind: '기타', text: '[거제시] 통행제한 안내 1. 명진터널 양방향' }));
  assert.ok(floodRelated({ kind: '기타', text: '구천댐 초당 80톤 자연방류 예상, 하천 주변 접근 금지' }));
  assert.equal(floodRelated({ kind: '기타', text: '전국적인 무더위로 물놀이 사고 급증. 위험지역 접근금지' }), null);
  assert.equal(floodRelated({ kind: '폭염', text: '도내 폭염특보 발효중' }), null);
  assert.equal(floodRelated({ kind: '기타', text: '전신주 파손 사고로 아주동 버스 운행 일시 중단' }), null);
  assert.equal(floodRelated({ kind: '호우', text: '현재 호우특보 해제되어 시내버스 정상운행' }), null);
});

test('no relevant message in the last 12 hours means no first-stage alert (existing screen stays)', () => {
  const r = alertCheck([msg('a', 13, '호우', '호우경보 발효'), msg('b', 1, '폭염', '폭염특보')], calm, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state, 'none');
});

test('relevant message + calm local data = 주의, with the reasons shown', () => {
  const r = alertCheck([msg('a', 2, '호우', '거제시 호우경보 발효, 저지대 주의')], calm, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state, 'triggered');
  if (r.state !== 'triggered') return;
  assert.equal(r.level, '주의');
  assert.deepEqual(r.matches[0].reasons.slice(0, 3), ['경상남도 거제시 수신', '호우', '2시간 전']);
  assert.match(r.action, /미리 확인/); assert.ok(r.action.length <= 18);
});

test('relevant message + heavy local rain = 위험', () => {
  const r = alertCheck([msg('a', 2, '호우', '호우경보 발효')], heavy, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state === 'triggered' && r.level, '위험');
});

test('a blocked/evacuation place within 2 km makes it 위험 even when local rain is calm', () => {
  const near = msg('n', 1, '기타', '고현천 하상도로 전면 통제', { places: [{ name: '고현천', kind: '하천', action: '통제·금지', quote: '고현천', lat: 34.88461, lng: 128.62804 }] });
  const r = alertCheck([near], calm, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state === 'triggered' && r.level, '위험');
  assert.ok(r.matches[0].near && r.matches[0].near.km < 1);
});

test('a place farther than 2 km or with only 주의 does not force 위험', () => {
  const far = msg('f', 1, '기타', '함목삼거리 통제', { places: [{ name: '함목삼거리', kind: '교차로', action: '통제·금지', quote: '함목삼거리', lat: 34.74168, lng: 128.65082 }] });
  const watch = msg('w', 1, '홍수', '독봉교 지점 주의', { places: [{ name: '고현천 독봉교', kind: '하천', action: '주의', quote: '독봉교', lat: 34.8772, lng: 128.6333 }] });
  const r = alertCheck([far, watch], calm, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state === 'triggered' && r.level, '주의');
  assert.ok(kmBetween(gohyeon, { lat: 34.74168, lng: 128.65082 }) > 2);
});

test('missing local data never says safe: 주의 with an uncertainty note', () => {
  const r = alertCheck([msg('a', 2, '호우', '호우경보 발효')], unknown, gohyeon, '경상남도 거제시', now);
  assert.equal(r.state, 'triggered');
  if (r.state !== 'triggered') return;
  assert.equal(r.level, '주의'); assert.ok(r.uncertain); assert.match(r.action, /현장 안내/); assert.match(r.brief, /확인 불가/);
});

test('a heavy-rain release message ends the first stage; a newer control message re-triggers it', () => {
  const before = msg('a', 5, '호우', '호우경보 발효');
  const release = msg('r', 3, '호우', '현재 호우특보 해제되어 시내버스 정상운행 중');
  const released = relevantAlerts([before, release], gohyeon, '거제시', now);
  assert.equal(released.matches.length, 0); assert.equal(released.released?.id, 'r');
  const later = msg('c', 1, '기타', '도로통제 구간안내 장평파출소~장평포레나');
  assert.equal(relevantAlerts([before, release, later], gohyeon, '거제시', now).matches.length, 1);
});
