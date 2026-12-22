import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shelterPicks, pickLine } from '../src/domain/shelterPicks';
import { ruleMentions, openingCheck, FLOODED_PATTERN } from '../src/server/shelterOpenings';
import { validateFacilityCheck } from '../src/server/operationsStore';
import { facilityLiveStatus, type FacilityCheck } from '../src/domain/operations';
import type { ShelterRecommendation } from '../src/types';

const now = Date.parse('2026-08-17T03:00:00+09:00');
const check = (id: string, extra: Partial<FacilityCheck>): FacilityCheck => ({ shelterId: id, operation: 'open', remainingPlaces: null, access: 'unknown', checkedAt: new Date(now - 600000).toISOString(), expiresAt: new Date(now + 3600000).toISOString(), source: '관제 담당자 입력', ...extra });
const rec = (id: string, lat: number, lng: number, ev?: FacilityCheck, eligible = true): ShelterRecommendation => ({ shelter: { id, name: id, lat, lng, distance: 0, status: '운영정보 미제공', operationalEvidence: ev } as never, rank: 0, score: 0, eligible, label: '후보', reasons: [], requiredChecks: [] });
const e = (r: ShelterRecommendation, km: number) => ({ item: r, distanceKm: km });

test('rule order: exclude flooded/closed/full, push back near-hazard and busy, pull forward opened, then distance', () => {
  const list = [
    e(rec('가까움', 34.880, 128.620), 0.3),
    e(rec('개방', 34.870, 128.640, check('개방', {})), 0.9), // 통제 장소에서 500m 밖
    e(rec('혼잡', 34.872, 128.645, check('혼잡', { crowding: 'busy' })), 0.5),
    e(rec('통제근처', 34.8846, 128.6280), 0.4),
    e(rec('침수', 34.879, 128.619, check('침수', { operation: 'unknown', access: 'blocked', flooded: true }), false), 0.2),
    e(rec('마감', 34.878, 128.618, check('마감', { remainingPlaces: 0 })), 0.25),
  ];
  const hazards = [{ name: '고현천', action: '통제·금지', lat: 34.88461, lng: 128.62804 }];
  const p = shelterPicks(list, hazards, now);
  assert.deepEqual(p.filter(x => x.rank).map(x => x.item.shelter.id), ['개방', '가까움', '혼잡']);
  assert.equal(p.find(x => x.item.shelter.id === '통제근처')!.rank, null);
  assert.equal(p.find(x => x.item.shelter.id === '침수')!.excluded, '침수 · 추천 제외');
  assert.equal(p.find(x => x.item.shelter.id === '마감')!.excluded, '마감 · 추천 제외');
  assert.equal(pickLine(p[0]), '1순위 · 개방 확인 · 0.9km');
});

test('flooded status: validator accepts only with blocked access; label differs for 관제 vs 재난문자', () => {
  const ok = validateFacilityCheck({ ...check('a', { operation: 'unknown', access: 'blocked', flooded: true }) }, now);
  assert.equal(ok.flooded, true);
  assert.throws(() => validateFacilityCheck({ ...check('a', { flooded: true }) }, now));
  assert.equal(facilityLiveStatus(ok, now)?.label, '침수됨 · 다른 시설 이용');
  assert.equal(facilityLiveStatus({ ...ok, source: '재난문자 자동 연결 · 거제시' }, now)?.label, '침수 보고 · 확인 필요');
});

test('SMS flooded mention only when the facility itself is flooded', () => {
  assert.ok(FLOODED_PATTERN.test('장평주민센터 침수로 고현초등학교로 대피 바랍니다'));
  assert.equal(FLOODED_PATTERN.test('고현초등학교 대피소 개방, 저지대 침수 우려'), false);
  const m = ruleMentions('[거제시] 장평주민센터 침수로 고현초등학교로 대피 바랍니다');
  assert.deepEqual(m.map(x => [x.name, x.state]), [['장평주민센터', '침수']]);
  const c = openingCheck({ id: '1', issuedAt: new Date(now).toISOString(), text: '[거제시] 장평주민센터 침수', regions: ['경상남도 거제시'] }, m[0], { id: 's1', name: '장평주민센터', address: '경상남도 거제시' }, now);
  assert.equal(c.access, 'blocked'); assert.equal((c as { flooded?: true }).flooded, true);
  assert.equal(validateFacilityCheck(c, now).flooded, true);
});
