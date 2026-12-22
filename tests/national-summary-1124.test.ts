import test from 'node:test';
import assert from 'node:assert/strict';
import { nationalSummary } from '../src/components/NationalOverview';
import { queryRegions } from '../src/domain/nationalRegions';
import type { NationalLiveOverview, NationalObservation } from '../src/domain/nationalOverview';

const region = (i: number) => queryRegions.filter(r => r.district && !r.town)[i];
const obs = (i: number, rain: number): NationalObservation => ({ region: region(i), rain, synthetic: false, score: null, level: '판단 보류', observedAt: new Date().toISOString() });
const data = (over: Partial<Record<'rain' | 'warnings' | 'alerts', string>> = {}) => ({
  checkedAt: new Date().toISOString(),
  rain: { state: over.rain ?? 'received', stationCount: 735, matchedStations: 700, districts: [], message: '' },
  warnings: { state: over.warnings ?? 'received', message: '', items: [
    { regionUpName: '강원', regionName: '속초시평지', issuedAt: '2026-11-24T00:00:00Z', effectiveAt: '', kind: '건조', level: '주의', command: '발표', endNote: '', sea: false },
    { regionUpName: '경상북도', regionName: '포항시', issuedAt: '2026-11-24T00:00:00Z', effectiveAt: '', kind: '강풍', level: '주의', command: '발표', endNote: '', sea: false },
    { regionUpName: '동해', regionName: '동해바깥먼바다', issuedAt: '2026-11-24T00:00:00Z', effectiveAt: '', kind: '풍랑', level: '경보', command: '발표', endNote: '', sea: true } ] },
  alerts: { state: over.alerts ?? 'received', message: '', items: [{}, {}, {}] },
}) as unknown as NationalLiveOverview;
const val = (rows: ReturnType<typeof nationalSummary>, id: string) => rows.find(r => r.id === id)!;

test('전국 요약 띠는 실제 관측으로 숫자를 만든다(해상 특보는 빼고, 0은 회색 표시)', () => {
  const rows = nationalSummary(data(), [obs(0, 0), obs(1, 0.5), obs(2, 31), obs(3, 0)]);
  assert.equal(val(rows, 'obs').value, '4');
  assert.equal(val(rows, 'rainy').value, '2');
  assert.equal(val(rows, 'heavy').value, '1');
  assert.equal(val(rows, 'max').value, '31');
  // 11-24: 큰 숫자는 호우·태풍 특보(여기선 0), 전체 특보는 단위에. 재난문자는 침수 관련만 큰 숫자, 전체는 단위에.
  assert.equal(val(rows, 'warn').value, '0'); assert.match(val(rows, 'warn').unit, /전체 특보 2건/); assert.match(val(rows, 'warn').unit, /건조/); assert.match(val(rows, 'warn').unit, /강풍/);
  assert.equal(val(rows, 'sms').value, '0'); assert.match(val(rows, 'sms').unit, /전체 3건/);
  const dry = nationalSummary(data(), [obs(0, 0)]);
  assert.equal(val(dry, 'heavy').zero, true);
});

test('받지 못한 자료는 0이 아니라 미확인', () => {
  const rows = nationalSummary(data({ rain: 'error', warnings: 'error', alerts: 'error' }), [obs(0, 5)]);
  for (const id of ['obs', 'rainy', 'heavy', 'max', 'warn', 'sms']) assert.equal(val(rows, id).value, '미확인', id);
});
