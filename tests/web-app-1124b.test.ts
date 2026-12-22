// 11-24 웹·앱 요청 묶음 회귀 시험: 과거 사건 시연(앱), 상단 바 주소, 특보 시·도 묶음, 시설 그림 종류.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pastEventData, PAST_EVENTS, isPastEvent } from '../src/domain/pastEvents';
import { scenarioData } from '../src/domain/demo';
import { topHref, TOP_MODES } from '../src/control/ControlTopbar';
import { warningProvince } from '../src/control/liveAlertRegions';
import { facilityKind } from '../src/domain/facilityKind';
import { zoneCard } from '../src/domain/hazardCard';

test('과거 사건(오송·거제): 그 사건 위치·대피소·침수 위치로 앱 자료를 만든다', () => {
  assert.equal(PAST_EVENTS.length, 2);
  const osong = scenarioData('과거 사건: 오송');
  assert.match(osong.userLocation.address, /오송/);
  assert.ok(osong.riskZones.some(z => z.name === '궁평2지하차도' && Math.abs(z.lat - 36.6225) < 0.001));
  assert.ok(osong.shelters.length >= 3 && osong.shelters.every(s => /청주시 흥덕구/.test(s.address ?? '')));
  // 11-25: 기상청 보존 시간 강수(AWS 181 05~06시 26.0mm, 다음 1시간 실측 17.6mm)로 채운다.
  assert.equal(osong.weather.currentRainfall, 26.0);
  assert.equal(osong.weather.expectedRainfall1h, 17.6);
  assert.equal(pastEventData('과거 사건: 거제').weather.currentRainfall, 116.8);
  assert.ok(osong.aiAnalysis.factors!.find(f => f.id === 'rain')!.available, '재현 강수가 판단 근거에도 들어간다');
  assert.equal(osong.aiAnalysis.level, '위험');
  const geoje = pastEventData('과거 사건: 거제');
  assert.equal(geoje.weather.riverLevel, 3.87);
  assert.ok(geoje.shelters[0].distance <= geoje.shelters[geoje.shelters.length - 1].distance);
  assert.ok(isPastEvent('과거 사건: 거제') && !isPastEvent('침수위험'));
  assert.equal(zoneCard(osong.riskZones[0], { synthetic: true }).source, 'past');
});

test('관제 상단 바: 메뉴·데이터 모드 주소', () => {
  assert.ok(TOP_MODES.includes('과거 사건'));
  assert.equal(topHref('reviews', '평상시'), '/operations?mode=live');
  assert.equal(topHref('sources', '평상시'), '/dashboard?view=sources');
  assert.match(topHref('incidents', '침수위험'), /scenario=.*&view=incidents/);
});

test('발효 중 특보 시·도 묶음: 특보구역 코드·지역 이름으로 시·도를 정한다', () => {
  const w = (regionUpName: string, regionName: string, regionId: string) => ({ regionId, regionUpName, regionName, issuedAt: '', effectiveAt: '', kind: '강풍', level: '주의', command: '발표', endNote: '', sea: false });
  assert.equal(warningProvince(w('고성군', '고성군평지', 'L1022210')), '강원');
  assert.equal(warningProvince(w('전라남도', '목포시', 'L1052100')), '전남·광주');
  assert.equal(warningProvince(w('서해5도', '백령도.대청도', 'L1014200')), '인천');
});

test('시설 그림 종류: 경로당·초등학교·회관·복지관·종교·숙박', () => {
  assert.equal(facilityKind('가파리경로당').kind, 'elderly');
  assert.equal(facilityKind('강정초등학교').kind, 'school');
  assert.equal(facilityKind('양정마을회관').kind, 'community');
  assert.equal(facilityKind('서귀포시장애인회관').kind, 'welfare');
  assert.equal(facilityKind('제2청사').kind, 'building');
  assert.equal(facilityKind('남원생활체육관').kind, 'gym');
});
