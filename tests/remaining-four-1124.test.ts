// 11-24 오판 점검 남은 과제 4건(지역 일치·최종 단계 통일·도보 검사 유효기간·전국 지점값 덮어쓰기) + 전국 지역 연결 점검 회귀 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryRegions, regionNameMatch, splitDistrict, regionAtReference, REPRESENTATIVE_POINT_FIX } from '../src/domain/nationalRegions';
import { alertRegionMatch } from '../src/server/officialAlerts';
import { regionFromKakao, RegionAt } from '../src/server/regionAt';
import { liveAlertRegions } from '../src/control/liveAlertRegions';
import { mergeOverviewRows, overviewRegion, type NationalObservation } from '../src/domain/nationalOverview';
import { districtOffice } from '../src/domain/facilityPresentation';
import { combinedLight } from '../src/components/AlertCheckCard';
import townFixes from '../src/data/townPointFixes.json';

const jangan = queryRegions.find(r => r.district === '수원시장안구' && !r.town)!;
const gwonseon = queryRegions.find(r => r.district === '수원시권선구' && !r.town)!;

test('구가 있는 시: "수원시"·"수원시 장안구" 문자가 장안구에 일치, 다른 구 문자는 불일치', () => {
  assert.deepEqual(splitDistrict('창원시마산합포구'), ['창원시', '마산합포구']);
  assert.deepEqual(splitDistrict('종로구'), ['종로구']);
  assert.ok(alertRegionMatch(jangan, '경기도 수원시'));
  assert.ok(alertRegionMatch(jangan, '경기도 수원시 장안구'));
  assert.ok(alertRegionMatch(jangan, '경기 수원시장안구'));
  assert.ok(alertRegionMatch(jangan, '경기도 전체'));
  assert.ok(!alertRegionMatch(jangan, '경기도 수원시 권선구'));
  assert.ok(!alertRegionMatch(jangan, '경기도 용인시'));
  assert.ok(regionNameMatch(jangan, '경기도 수원시'));
  assert.ok(!regionNameMatch(gwonseon, '경기도 수원시 장안구'));
  const town = queryRegions.find(r => r.district === '수원시장안구' && r.town);
  if (town) { assert.ok(alertRegionMatch(town, '경기도 수원시')); assert.ok(alertRegionMatch(town, `경기도 수원시 장안구 ${town.town}`)); }
});

test('GPS 좌표 → 카카오 행정구역(코드·이름)으로 실제 시·군·구를 찾는다', async () => {
  assert.equal(regionFromKakao([{ region_type: 'B', code: '4111112900', region_1depth_name: '경기도', region_2depth_name: '수원시 장안구' }])?.code, jangan.code);
  assert.equal(regionFromKakao([{ region_type: 'H', code: '9999999999', region_1depth_name: '경기', region_2depth_name: '수원시 권선구' }])?.code, gwonseon.code);
  assert.equal(regionFromKakao([]), undefined);
  let calls = 0;
  const ra = new RegionAt(async () => { calls++; return [{ region_type: 'B', code: '4111112900', region_1depth_name: '경기도', region_2depth_name: '수원시 장안구' }]; });
  assert.equal((await ra.resolve(37.3, 127.01))?.code, jangan.code);
  await ra.resolve(37.3001, 127.0101); assert.equal(calls, 1);
  assert.equal(await ra.resolve(10, 10), null);
});

test('특보구역 "수원시"는 수원의 네 구 모두에, 도를 모르는 "중구"는 잇지 않는다', () => {
  const now = Date.now(), w = (o: object) => ({ regionUpName: '경기도', regionName: '수원시', issuedAt: new Date(now).toISOString(), effectiveAt: new Date(now).toISOString(), kind: '호우', level: '주의보', command: '발표', endNote: '', sea: false, ...o });
  const r = liveAlertRegions([w({})], [], now);
  assert.equal(r.filter(x => x.sub.includes('수원시')).length, 4);
  assert.equal(liveAlertRegions([w({ regionUpName: '어딘가', regionName: '중구' })], [], now).length, 0);
});

test('특보구역 코드로 시·도를 가르고, 대도시 권역·섬도 잇는다', () => {
  const now = Date.now(), w = (regionUpName: string, regionName: string, regionId: string) => ({ regionId, regionUpName, regionName, issuedAt: new Date(now).toISOString(), effectiveAt: new Date(now).toISOString(), kind: '호우', level: '경보', command: '발표', endNote: '', sea: false });
  assert.deepEqual(liveAlertRegions([w('고성군', '고성군평지', 'L1022210')], [], now).map(r => r.sub), ['강원특별자치도 고성군']);
  const seoul = liveAlertRegions([w('서울특별시', '서울동남권', 'L1100100')], [], now);
  assert.equal(seoul.length, 1); assert.equal(seoul[0].label, '서울 동남권'); assert.match(seoul[0].sub, /서울특별시/);
  assert.match(liveAlertRegions([w('흑산도.홍도', '흑산도.홍도', 'L1052500')], [], now)[0].sub, /신안군/);
  assert.match(liveAlertRegions([w('서해5도', '백령도.대청도', 'L1014200')], [], now)[0].sub, /옹진군/);
  assert.match(liveAlertRegions([w('전라남도', '목포시', 'L1052100')], [], now)[0].sub, /전남광주통합특별시 목포시/);
});

test('전국 화면: 예전 조회 지점 0mm가 최신 지역 집계 50mm를 덮지 않는다', () => {
  const now = Date.now(), iso = (m: number) => new Date(now - m * 60_000).toISOString();
  const live: NationalObservation[] = [{ region: jangan, rain: 50, observedAt: iso(5), synthetic: false, score: null, level: '판단 보류' }];
  const oldLocal: NationalObservation[] = [{ region: jangan, rain: 0, observedAt: iso(200), synthetic: false, score: 5, level: '낮음' }];
  assert.equal(mergeOverviewRows(live, oldLocal, now)[0].rain, 50);
  assert.equal(mergeOverviewRows(live, oldLocal, now)[0].level, '판단 보류');
  const freshLocal: NationalObservation[] = [{ region: jangan, rain: 45, observedAt: iso(10), synthetic: false, score: 72, level: '경계' }];
  // 지점 3mm·집계 50mm처럼 크게 다르면 단계를 붙이지 않는다.
  assert.equal(mergeOverviewRows(live, [{ region: jangan, rain: 3, observedAt: iso(10), synthetic: false, score: 5, level: '안전' as never }], now)[0].level, '판단 보류');
  const m = mergeOverviewRows(live, freshLocal, now)[0];
  assert.equal(m.rain, 50); assert.equal(m.level, '경계');
});

test('전국 점검: 구가 있는 시 주소·구청 이름, 대표 지점 9곳 보정', () => {
  assert.equal(overviewRegion({ lat: 0, lng: 0, address: '경기 수원시 장안구 정조로 1' })?.code, jangan.code);
  assert.equal(overviewRegion({ lat: 0, lng: 0, address: '경남 거제시 고현동 1' })?.district, '거제시');
  assert.equal(districtOffice({ district: '수원시장안구' }), '수원시 장안구청');
  assert.equal(districtOffice({ address: '서울특별시 종로구 세종대로 1' }), '종로구청');
  for (const [code, town] of Object.entries(REPRESENTATIVE_POINT_FIX)) {
    const d = queryRegions.find(r => r.code === code)!, t = queryRegions.find(r => r.town === town && r.district === d.district && r.province === d.province)!;
    assert.equal(d.lat, t.lat, code); assert.equal(regionAtReference(d)?.code, code);
  }
});

test('읍·면·동 지점 보정 83곳이 적용된다', () => {
  const fixes = townFixes.points as unknown as Record<string, [number, number]>;
  assert.equal(Object.keys(fixes).length, 83);
  for (const [code, [lat, lng]] of Object.entries(fixes)) { const r = queryRegions.find(x => x.code === code)!; assert.ok(r?.town, code); assert.equal(r.lat, lat); assert.equal(r.lng, lng); }
});

test('최종 단계: 재난문자 판단이 있으면 관제·운전 모드도 시민 앱과 같은 단계', () => {
  const low = { level: '낮음', score: 10 } as never;
  const hit = { state: 'triggered', level: '위험', matches: [], why: [], action: '', brief: 'b', uncertain: false } as never;
  assert.equal(combinedLight(low, hit), '위험');
  assert.equal(combinedLight(low, { state: 'none', matches: [] } as never), '낮음');
});

test('검토 반영: 양구군 특보·사고 통제·수위계 공사·차로 수·확대설치·세종 주소·날씨 격자', async () => {
  const { hazardBrief } = await import('../src/domain/hazardBrief');
  const { nonWeatherClosure } = await import('../src/domain/risk');
  const { kmaGrid } = await import('../src/domain/nationalRegions');
  const { timeText } = await import('../src/domain/hazardCard');
  const now = Date.now();
  const yg = liveAlertRegions([{ regionId: 'L1022810', regionUpName: '양구군', regionName: '양구군평지', issuedAt: new Date(now).toISOString(), effectiveAt: new Date(now).toISOString(), kind: '호우', level: '주의', command: '발표', endNote: '', sea: false }], [], now);
  assert.match(yg[0]?.sub ?? '', /양구군/);
  assert.equal(nonWeatherClosure({ type: '통제', name: 'A', description: '[돌발] 차량 전복 1차로 통제' } as never), true);
  assert.equal(hazardBrief({ type: '통제', name: 'B', description: '[공사] 수위계 설치 공사로 부분통제' }).cause, '공사');
  assert.equal(hazardBrief({ type: '통제', name: 'C', description: '[통제] 편도 2차로 중 1차로 통제' }).effect, '1차로 통제');
  assert.notEqual(hazardBrief({ type: '통제', name: 'D', description: '교차로 확대설치 작업 부분통제' }).cause, '결빙');
  assert.equal(overviewRegion({ lat: 0, lng: 0, address: '세종특별자치시 한솔동 1' })?.district, '세종특별자치시');
  // 원자료 격자와 같은 식인지(보정 안 한 지점 표본) + 보정 지점은 새 좌표의 격자
  const sample = queryRegions.filter(r => r.town && !(r.code in (townFixes.points as object))).filter((_, i) => i % 200 === 0);
  const same = sample.filter(r => { const g = kmaGrid(r.lat, r.lng); return g.nx === r.nx && g.ny === r.ny; }).length;
  assert.ok(same / sample.length > 0.8, `격자 일치 ${same}/${sample.length}`);
  const fixed = queryRegions.find(r => r.code === Object.keys(townFixes.points)[0])!;
  assert.deepEqual(kmaGrid(fixed.lat, fixed.lng), { nx: fixed.nx, ny: fixed.ny });
  const t = Date.parse('2026-11-25T15:10:00Z'); // KST 11/26 00:10
  assert.match(timeText('2026-11-24T14:30:00Z', undefined, t) ?? '', /^2026\.11\.24부터$/); // KST 11/24 23:30 → 이틀 전 날짜
});
