// 11-24 사용자 요청: 앱 더보기에서 과거 사건(오송·거제)을 고르면 그 사건 당시 자료로 앱 화면(위험 단계·대피소·침수 위치)을 보여 준다.
// 원칙: 보존 기록에 있는 값만 쓴다.
// 11-25 사용자 요청(재현인데 강수가 비어 있음): 기상청 보존 시간 강수로 채운다. 현재 비 = 기준 시각 직전 1시간 관측(가장 가까운 관측소),
//   1시간 예보 칸 = 당시 예보가 보존되지 않아 '다음 1시간 실측'으로 대신한다(화면 아래 각주로 밝힘).
//   오송: AWS 181(현장 4.6km) 05~06시 26.0mm, 06~07시 17.6mm / 거제: ASOS 294 02~03시 116.8mm, 03~04시 111.6mm.
// 대피소는 행정안전부 등록 임시주거시설(실제 명단·좌표·정원), 위치가 대략인 곳은 approximate 표시.
import type { MockData, RiskZone, Shelter } from '../types';
import { assessRisk } from './risk';
import { distanceMeters } from './routing';

export type PastEventId = '과거 사건: 오송' | '과거 사건: 거제';
export const PAST_EVENTS: Array<{ id: PastEventId; title: string; when: string; summary: string }> = [
  { id: '과거 사건: 오송', title: '2023.07 청주 오송 궁평2지하차도', when: '2023-07-15 06:40 KST 기준', summary: '미호천교 홍수경보 · 수위 29.02m로 궁평2지하차도 통제 요건을 충족한 시점(침수 2시간 전)' },
  { id: '과거 사건: 거제', title: '2026.08 거제 고현천 호우', when: '2026-08-17 03:40 KST 기준', summary: '독봉교 수위 3.87m(심각 기준 3.07m 초과) · 보존 관측 최고 수위 시점' },
];
export const isPastEvent = (s: string): s is PastEventId => s === '과거 사건: 오송' || s === '과거 사건: 거제';

const shelter = (id: string, name: string, lat: number, lng: number, capacity: number, address: string, from: { lat: number; lng: number }): Shelter => {
  const km = distanceMeters(from, { lat, lng }) / 1000;
  return { id, name, lat, lng, capacity, address, distance: Number(km.toFixed(2)), estimatedTimeWalk: Math.max(1, Math.round(km / 4.5 * 60)), estimatedTimeDrive: Math.max(1, Math.round(km / 25 * 60)),
    capacityAvailable: false, isHigherGround: false, wheelchairAccessible: false, status: '운영정보 미제공', phone: '', source: '행정안전부 등록 임시주거시설 · 당시 개방 여부 미확인' } as Shelter;
};

export function pastEventData(id: PastEventId): MockData {
  if (id === '과거 사건: 오송') {
    const at = '2023-07-15T06:40:00+09:00';
    const userLocation = { lat: 36.6205, lng: 127.3365, address: '충북 청주시 흥덕구 오송읍 · 과거 사건 재현 위치' };
    const riskZones: RiskZone[] = [
      { id: 'osong-underpass', type: '지하차도', name: '궁평2지하차도', lat: 36.62251, lng: 127.34524, radius: 150, severity: 'blocked',
        description: '[기록] 06:40 미호천교 수위 29.02m로 통제 요건 충족 · 당시 통제 없음 · 08:40 완전 침수', observedAt: '2023-07-15T06:40:00+09:00', source: '과거 사건 재현 · 국무조정실 감찰 결과 등(출처 A)' } as RiskZone,
      { id: 'osong-levee', type: '침수', name: '미호강 임시제방(대략 위치)', lat: 36.6262, lng: 127.3478, radius: 250, severity: 'blocked',
        description: '[당시] 미호강 홍수경보 · 임시제방 구간(이후 07:50 월류, 08:09 붕괴) · 위치는 대략', observedAt: at, source: '과거 사건 재현 · 출처 A', approximate: true } as RiskZone,
    ];
    const shelters = [
      shelter('osong-1', '오송초등학교', 36.613039, 127.325781, 200, '충청북도 청주시 흥덕구 오송읍 오송2길 26', userLocation),
      shelter('osong-2', '오송중학교', 36.626543, 127.330324, 132, '충청북도 청주시 흥덕구 오송읍 만수2길 13', userLocation),
      shelter('osong-3', '만수초등학교', 36.626993, 127.329053, 211, '충청북도 청주시 흥덕구 오송읍 만수2길 11', userLocation),
      shelter('osong-4', '강내면행정복지센터', 36.621146, 127.357332, 101, '충청북도 청주시 흥덕구 강내면 태성탑연로 421-23', userLocation),
    ].sort((a, b) => a.distance - b.distance);
    const weather = { currentRainfall: 26.0, expectedRainfall1h: 17.6, riverLevel: 29.02, riverLevelStatus: '위험' as const };
    const aiAnalysis = assessRisk({ weather: { ok: true, observedAt: '2023-07-15T06:00:00+09:00', currentRainfall: 26.0, expectedRainfall1h: 17.6, forecastAt: '2023-07-15T07:00:00+09:00' } as never, river: { ok: true, observedAt: '2023-07-15T06:40:00+09:00', status: '위험', waterLevel: 29.02, thresholdAvailable: true, basinMatched: true, distanceKm: 1.5, stationName: '미호천교(기록)' } as never, traffic: { ok: true, fetchedAt: at, items: riskZones } }, Date.parse(at) + 5 * 60_000);
    return { userLocation, weather, riskZones, shelters, routes: [], lastUpdated: '2023.07.15 06:40 기록', aiAnalysis } as MockData;
  }
  const at = '2026-08-17T03:40:00+09:00';
  const userLocation = { lat: 34.8806, lng: 128.6211, address: '경남 거제시 고현동 · 과거 사건 재현 위치' };
  const riskZones: RiskZone[] = [
    { id: 'geoje-gauge', type: '침수', name: '고현천 독봉교 주변', lat: 34.87722, lng: 128.63333, radius: 200, severity: 'warning',
      description: '[관측] 수위 3.87m · 심각 기준 3.07m 초과 · 도로 침수 깊이 아님', observedAt: at, source: '과거 사건 재현 · 낙동강홍수통제소 보존 관측', approximate: true } as RiskZone,
    { id: 'geoje-up-1', type: '지하차도', name: '장평지하차도', lat: 34.88957, lng: 128.60905, radius: 80, severity: 'warning',
      description: '[참고] 고현천 수위 심각 단계 시 진입 확인 대상 · 당시 통제·침수 기록 미확보', observedAt: at, source: '거제시 지하차도 목록 · 과거 사건 재현', approximate: true } as RiskZone,
    { id: 'geoje-up-2', type: '지하차도', name: '코아루 앞 지하차도', lat: 34.88876, lng: 128.60544, radius: 60, severity: 'warning',
      description: '[참고] 수위 심각 단계 시 진입 확인 대상 · 당시 통제·침수 기록 미확보', observedAt: at, source: '거제시 지하차도 목록 · 과거 사건 재현', approximate: true } as RiskZone,
  ];
  const shelters = [
    shelter('geoje-1', '고현동주민자치센터', 34.88211, 128.61861, 50, '경상남도 거제시 고현동', userLocation),
    shelter('geoje-2', '거제시실내체육관', 34.88195, 128.61718, 443, '경상남도 거제시 고현동', userLocation),
    shelter('geoje-3', '장평동주민센터', 34.88943, 128.60946, 79, '경상남도 거제시 장평3로 10', userLocation),
    shelter('geoje-4', '장평초등학교', 34.89356, 128.60776, 234, '경상남도 거제시 장평1로 116', userLocation),
  ].sort((a, b) => a.distance - b.distance);
  const weather = { currentRainfall: 116.8, expectedRainfall1h: 111.6, riverLevel: 3.87, riverLevelStatus: '위험' as const };
  const aiAnalysis = assessRisk({ weather: { ok: true, observedAt: '2026-08-17T03:00:00+09:00', currentRainfall: 116.8, expectedRainfall1h: 111.6, forecastAt: '2026-08-17T04:00:00+09:00' } as never, river: { ok: true, observedAt: at, status: '위험', waterLevel: 3.87, thresholdAvailable: true, basinMatched: true, distanceKm: 0.6, stationName: '거제시(독봉교) 기록' } as never, traffic: { ok: true, fetchedAt: at, items: riskZones } }, Date.parse(at) + 5 * 60_000);
  return { userLocation, weather, riskZones, shelters, routes: [], lastUpdated: '2026.08.17 03:40 기록', aiAnalysis } as MockData;
}
