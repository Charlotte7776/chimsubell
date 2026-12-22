import type { AIRiskAnalysis, LiveFloodZone, LiveRiver, LiveTraffic, LiveWeather, RiskFactor, RiskReference } from '../types';

// 11-23 홍수위험지도 침수 예상 구역(올리기 전용). 최악을 가정한 지도라 단독으로는 단계를 바꾸지 않는다.
// 조건: 100년 빈도 침수 예상 구역(깊이 무관) + 지금 비 시간당 30mm 이상(또는 다음 1시간 50mm 이상 예보) → 최소 '경계'(=주의에서 한 단계).
// 기준 근거(서울 침수흔적 2010~2025, 12개 구, scripts/flood-criterion-seoul.ts): 100년 빈도 전체 구역은 면적 4.9%에 실제 침수 면적 31.5%가 들어
// 우연(4.9%)보다 약 6.4배. 0.5m 이상만 쓰면 면적 0.7%·적중 7.4%로 놓침이 너무 많다. 30·50·80년 빈도는 적중이 더 낮다.
export const FLOOD_ZONE_POLICY = { minDepthM: 0, rainMm: 30, forecastMm: 50, floor: 70 } as const;
export function floodZoneApplies(flood: LiveFloodZone | undefined) {
  return !!flood?.ok && flood.inZone === true && (flood.minDepthM ?? 0) >= FLOOD_ZONE_POLICY.minDepthM && (flood.frequency === undefined || flood.frequency === 100);
}
import {validTrafficItem,validTrafficList} from './feedValidity';
import {forecastAmountDisplay} from './forecastAmount';

// Prototype decision policy, not an official warning threshold or trained probability.
export const RISK_POLICY = {
  version: 'RainPath 설명가능 규칙·퍼지 추론 v1.2',
  rainKnots: [[0, 0], [10, 20], [30, 55], [50, 80], [80, 100]],
  maxWeatherAgeMinutes: 120,
  maxRiverAgeMinutes: 60,
  maxTrafficAgeMinutes: 10,
  maxRiverDistanceKm: 10,
} as const;
/* 시간당 강수 위험 바닥값(mm). 기상청 호우 긴급재난문자 1시간 72mm 기준. */
export const RAIN_DANGER_MM = 72;

export const RISK_REFERENCES: RiskReference[] = [
  {
    id: 'kma-heavy-rain',
    label: '기상청 호우특보',
    role: '공식 기준 참고',
    detail: '주의보 3시간 60mm·12시간 110mm, 경보 3시간 90mm·12시간 180mm. RainPath의 1시간 점수와 동일 기준이 아니며 공식 특보를 대체하지 않습니다.',
    url: 'https://www.kma.go.kr/servlet/NeoboardProcess?bid=press&mode=download&num=1193544&fno=2',
  },
  {
    id: 'kma-heavy-rain-cbs',
    label: '기상청 호우 긴급재난문자',
    role: '공식 기준 참고',
    detail: '1시간 50mm 이상이면서 3시간 90mm 이상, 또는 1시간 72mm 이상이면 발송(2025년 전국 확대). RainPath 위험 단계의 강수 바닥값 72mm는 이 기준에 맞췄습니다.',
  },
  {
    id: 'underpass-guideline',
    label: '도로터널 방재·환기시설 설치 및 관리지침',
    role: '공식 기준 참고',
    detail: '지하차도는 침수심·하천수위·시우량을 함께 고려하고, 호우특보·급격한 수위 증가 시 진입통제와 우회 안내를 준비하도록 규정합니다.',
    url: 'https://law.go.kr/LSW/admRulLsInfoP.do?admRulId=32502&efYd=0',
  },
  {
    id: 'geoje-2026-case',
    label: '2026년 8월 거제 집중호우',
    role: '실제 사례',
    detail: '8월 15~19일 968.1mm, 8월 17일 6시간 509.9mm·1시간 124.5mm가 공식 발표되었습니다. 사건 수준 스트레스 시험에만 사용하며 침수 시공간 라벨은 아닙니다.',
    url: 'https://mcee.go.kr/home/web/newsRead.do?boardId=1885060&boardMasterId=939&menuId=10607',
  },
  {
    id: 'rainpath-policy',
    label: 'RainPath 내부 가중치',
    role: '시범 정책',
    detail: '현재강수 35%·1시간 예보 25%·하천 20%·도로 20%는 공모전 시연용 가설입니다. 침수확률이나 공식 경보 기준이 아닙니다.',
  },
];

export function observationTime(value?: string): number {
  if (!value || typeof value!=='string') return NaN;
  const iso=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  const digits=value.replace(/\D/g,'');
  if (!iso && ![12,14].includes(digits.length)) return NaN;
  const parts=iso?iso.slice(1,7).map(part=>Number(part??0)):[digits.slice(0,4),digits.slice(4,6),digits.slice(6,8),digits.slice(8,10),digits.slice(10,12),digits.slice(12,14)||'0'].map(Number);
  const [year,month,day,hour,minute,second]=parts,calendar=new Date(Date.UTC(year,month-1,day));
  if(year<1900||year>2200||calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day||hour>23||minute>59||second>59)return NaN;
  if(iso && iso[7]!=='Z' && (Number(iso[7].slice(1,3))>14||Number(iso[7].slice(4,6))>59))return NaN;
  return Date.parse(iso?value:`${digits.slice(0,4)}-${digits.slice(4,6)}-${digits.slice(6,8)}T${digits.slice(8,10)}:${digits.slice(10,12)}:${String(second).padStart(2,'0')}+09:00`);
}

export function isFresh(value: string | undefined, minutes: number, now = Date.now()) {
  const time = observationTime(value);
  return Number.isFinite(time) && now - time <= minutes * 60_000 && time - now <= 5 * 60_000;
}

function rainScore(value: number) {
  const points = RISK_POLICY.rainKnots;
  for (let i = 1; i < points.length; i++) {
    if (value <= points[i][0]) {
      const [x, y] = points[i - 1], [nextX, nextY] = points[i];
      return Math.max(0, y + (nextY - y) * (value - x) / (nextX - x));
    }
  }
  return 100;
}

export function usableRain(weather:LiveWeather,now=Date.now()) {
  return weather.ok && isFresh(weather.observedAt,RISK_POLICY.maxWeatherAgeMinutes,now) && Number.isFinite(weather.currentRainfall) && weather.currentRainfall!>=0;
}
export function usableForecast(weather:LiveWeather,now=Date.now()) {
  const time=observationTime(weather.forecastAt??'');
  return usableRain(weather,now) && Number.isFinite(weather.expectedRainfall1h) && weather.expectedRainfall1h!>=0 &&
    time>now && time<=now+65*60000 && (!weather.forecastIssuedAt || observationTime(weather.forecastIssuedAt)<=now && isFresh(weather.forecastIssuedAt,120,now));
}
export function usableTraffic(traffic:LiveTraffic|undefined,now=Date.now()) {
  return validTrafficList(traffic) && isFresh(traffic?.fetchedAt,RISK_POLICY.maxTrafficAgeMinutes,now);
}
export function routeRainRisk(weather:LiveWeather,now=Date.now()) {
  return usableRain(weather,now)&&weather.currentRainfall!>=30 || usableForecast(weather,now)&&weather.expectedRainfall1h!>=50;
}

// Attention is an observation-reference stage, not a newly calibrated risk score.
// Do not assign it a numeric weight merely to enable it without applicability evidence.
const riverScores: Partial<Record<NonNullable<LiveRiver['status']>,number>> = {안전:0,주의:40,경계:75,위험:100};

// 11-24 공사·행사·집회 등 날씨와 무관한 도로 통제. 침수·호우·토사 등 날씨 말이 같이 있으면 날씨 관련으로 본다(놓치지 않는 쪽).
// 11-24 Codex 점검: '하천'·'수위'는 "하천 정비공사"처럼 공사 대상 이름에도 나와 공사 제외가 실패했다 → 원인을 뜻하는 말만.
export const WEATHER_CLOSURE = /침수|범람|호우|폭우|강우|집중호우|물\s?고임|수위\s?(상승|증가|위험)|하천\s?(범람|수위|월류)|월류|토사|산사태|낙석|유실|홍수|태풍/;
// 11-24 점검(2차): 사고·차량화재·고장차·낙하물·청소·점검·도색, 겨울철 결빙·제설·대설, 강풍 통제도 침수와 무관.
export const NON_WEATHER_CLOSURE = /공사|집회|행사|시위|행진|마라톤|축제|무대|퍼레이드|촬영|보수|정비|철거|포장|굴착|유지관리|사고|추돌|전복|화재|고장|낙하물|청소|점검|도색|결빙|제설|대설|적설|빙판|살얼음|안개|강풍/;
export function nonWeatherClosure(z: { description?: string; name?: string; type?: string }): boolean {
  const text = `${z.description ?? ''} ${z.name ?? ''}`;
  if (z.type === '침수' || WEATHER_CLOSURE.test(text)) return false;
  return NON_WEATHER_CLOSURE.test(text);
}
export function assessRisk(input: { weather: LiveWeather; river: LiveRiver; traffic: LiveTraffic; flood?: LiveFloodZone }, now = Date.now()): AIRiskAnalysis {
  const { weather, river, traffic, flood } = input;
  const rainValid = usableRain(weather,now);
  const forecastValid = usableForecast(weather,now);
  const riverScore = river.status ? riverScores[river.status] : undefined;
  const riverValid = river.ok && Number.isFinite(river.waterLevel) && riverScore !== undefined && river.thresholdAvailable === true && river.basinMatched === true && (river.distanceKm ?? Infinity) <= RISK_POLICY.maxRiverDistanceKm && isFresh(river.observedAt, RISK_POLICY.maxRiverAgeMinutes, now);
  // 11-19 표준유역 참고(올리기 전용): 관측소 전용 유역은 없지만 같은 WAMIS 표준유역·5km 이내면
  // 하천 경계→최소 경계, 심각→최소 위험. 가중 평균·자료 충족률에는 넣지 않아 하천이 낮다고 점수가 내려가지 않는다.
  const riverRaiseOnly = !riverValid && river.ok && Number.isFinite(river.waterLevel) && river.thresholdAvailable === true && !!river.standardWatershed && (river.distanceKm ?? Infinity) <= 5 && isFresh(river.observedAt, RISK_POLICY.maxRiverAgeMinutes, now);
  const trafficValid = usableTraffic(traffic,now);
  // An incomplete list cannot justify a low index, but a valid known closure in
  // that list still raises the warning. Do not hide positive evidence.
  // 11-24 사용자 지적(구로구 '경계 70' 오판): UTIC 공사·행사·집회 통제가 '차단'으로 잡혀 비가 0인데도 최소 경계가 됐다.
  // 날씨와 무관한 통제(nonWeatherClosure)는 지도·경로에는 그대로 두고, 침수 위험 점수·최소 단계에서만 뺀다.
  const zones = traffic.ok && isFresh(traffic.fetchedAt,RISK_POLICY.maxTrafficAgeMinutes,now) && Array.isArray(traffic.items) ? traffic.items.filter(validTrafficItem).filter(z=>!nonWeatherClosure(z)).filter(z=>(!z.observedAt||!Number.isFinite(observationTime(z.observedAt))||observationTime(z.observedAt)<=now)&&(!z.expiresAt||!Number.isFinite(observationTime(z.expiresAt))||observationTime(z.expiresAt)>now)) : [];
  const blocked = zones.filter(z => z.severity === 'blocked');
  const worksCount = traffic.ok && Array.isArray(traffic.items) ? traffic.items.filter(validTrafficItem).filter(nonWeatherClosure).length : 0;
  const factors: RiskFactor[] = [
    { id: 'rain', label: '현재 강수', value: rainValid ? `${weather.currentRainfall} mm/h` : '자료 없음', score: rainValid ? rainScore(weather.currentRainfall!) : null, weight: 0.35, available: rainValid, detail: '시간당 강수 강도를 연속 점수로 환산' },
    { id: 'forecast', label: '다음 1시간 강수', value: forecastValid ? forecastAmountDisplay(weather.forecastAmount,weather.expectedRainfall1h).label : '자료 없음', score: forecastValid ? rainScore(weather.expectedRainfall1h!) : null, weight: 0.25, available: forecastValid, detail: '기상청 초단기예보의 다음 유효 예보 시각 사용. 범주형 예보는 내부 환산값으로 계산하며 정확한 강수량이 아님' },
    // 11-01: 수위 관측이 있는데 유역 연결 등 근거가 부족해 점수에서 제외되는 경우에도 관측값은 보여준다(점수·available 은 그대로).
    riverRaiseOnly ? { id: 'river', label: '인근 하천', value: `${river.waterLevel} m · ${river.status === '위험' ? '심각' : river.status === '안전' ? '관심 수위 미만' : river.status ?? '기준 미확인'} · 표준유역 참고`, score: null, weight: 0.20, available: false, detail: `${river.stationName ?? '관측소'} · ${river.distanceKm} km · ${river.standardWatershed!.reason}` } :
    { id: 'river', label: '인근 하천', value: riverValid ? (river.status ?? '자료 없음') : river.ok && Number.isFinite(river.waterLevel) ? `${river.waterLevel} m · ${river.status ?? '기준 미확인'} · 점수 제외` : '판단 자료 부족', score: riverValid ? riverScore! : null, weight: 0.20, available: riverValid, detail: riverValid ? `${river.stationName} · ${river.distanceKm} km · 유역 연결 확인(훈련에서는 가정)` : river.ok && Number.isFinite(river.waterLevel) ? `${river.stationName ?? '관측소 미확인'}${Number.isFinite(river.distanceKm) ? ` · ${river.distanceKm} km` : ''} · ${river.thresholdAvailable ? '기준수위 확인' : '기준수위 미확인'} · ${river.basinMatched ? '유역 연결 확인' : '조회 위치와 관측소의 유역 연결 근거 없음'} → 점수 제외${river.status==='관심' ? '. 관심 단계는 관측 참고 표시이며 정량 점수는 미산정' : ''}` : `거리·최신 수위·기준수위·동일 유역 연결이 모두 확인되어야 점수에 반영${river.status==='관심' ? '. 관심 단계는 관측 참고 표시이며 정량 점수는 미산정' : ''}` },
    { id: 'traffic', label: '침수·통제 제보', value: trafficValid ? `${blocked.length}개 차단 구간${worksCount ? ` · 침수 무관 통제(공사·사고 등) ${worksCount}건 제외` : ''}` : '자료 없음', score: trafficValid ? (blocked.length ? 100 : zones.length ? 35 : 0) : null, weight: 0.20, available: trafficValid, detail: worksCount ? 'UTIC 주변 5km 제보. 공사·사고·행사 등 침수 무관 통제는 지도·경로에만 쓰고 침수 점수에서는 뺌. 제보가 없다는 사실이 통행 안전을 보장하지 않음' : 'UTIC 주변 5km 제보. 제보가 없다는 사실이 통행 안전을 보장하지 않음' },
  ];
  const coverage = factors.reduce((sum, f) => sum + (f.available ? f.weight : 0), 0);
  let score: number | null = coverage > 0 ? Math.round(factors.reduce((sum, f) => sum + (f.score ?? 0) * f.weight, 0) / coverage) : null;
  let floor = 0;
  // 11-19 위험 바닥값 80→72mm: 기상청 호우 긴급재난문자(1시간 72mm, 전국)·서울시 침수경보(72mm)와 맞춤.
  // 원칙: 전국 공식 기준을 따르고, 공식 기준끼리 다르면 더 이른 쪽. 근거 11_본선준비/점수근거_20261119/.
  if (rainValid) floor = Math.max(floor, weather.currentRainfall! >= RAIN_DANGER_MM ? 90 : weather.currentRainfall! >= 50 ? 75 : weather.currentRainfall! >= 30 ? 50 : 0);
  if (forecastValid) floor = Math.max(floor, weather.expectedRainfall1h! >= 80 ? 80 : weather.expectedRainfall1h! >= 50 ? 65 : 0);
  if (riverValid || riverRaiseOnly) floor = Math.max(floor, river.status === '위험' ? 90 : river.status === '경계' ? 70 : 0);
  if (blocked.length) floor = Math.max(floor, 70);
  const floodRain = rainValid && weather.currentRainfall! >= FLOOD_ZONE_POLICY.rainMm || forecastValid && weather.expectedRainfall1h! >= FLOOD_ZONE_POLICY.forecastMm;
  const floodRaise = floodZoneApplies(flood) && floodRain && floor < FLOOD_ZONE_POLICY.floor && (score ?? 0) < FLOOD_ZONE_POLICY.floor;
  if (floodZoneApplies(flood) && floodRain) floor = Math.max(floor, FLOOD_ZONE_POLICY.floor);
  if (score !== null || floor>0) score = Math.max(score??0, floor);
  const insufficient = !rainValid || !trafficValid || coverage < 0.6;
  // Missing feeds may prevent a low-risk conclusion, never suppress a known hazard.
  const level = score !== null && score >= 85 ? '위험' : score !== null && score >= 65 ? '경계' : insufficient ? '판단 보류' : score !== null && score >= 30 ? '주의' : '낮음';
  if(level==='판단 보류') score=null;
  const actions = level === '위험' || level === '경계'
    ? ['침수·통제 구간과 지하차도 진입을 피하세요.', '현장 통제와 지자체 대피 안내를 먼저 확인하세요.']
    : level === '판단 보류' ? ['자료가 부족해 위험 수준을 확정할 수 없습니다.', '재난문자와 현장 통제 정보를 확인하세요.']
    : ['하천변·저지대의 상황 변화를 확인하세요.', '이동 전에 대피시설 운영 여부를 확인하세요.'];
  const floodCovered = !!flood?.ok && flood.covered === true;
  const limitations = ['학습·검증 전 규칙 기반 보조 지수이며 침수 확률이 아닙니다.',
    floodCovered ? '지형·침수심은 홍수위험지도(100년 빈도, 최악 가정)를 참고만 하며, 배수능력·동일 유역·시설 운영 정보는 미반영입니다.' : '지형·배수능력·침수심·동일 유역·시설 운영 정보는 미반영입니다.',
    '레이더는 연결 상태만 확인하며 지역 강수 추론에는 아직 사용하지 않습니다.'];
  if (insufficient) limitations.unshift('누락되거나 오래된 자료가 있어 낮은 점수를 안전 판정으로 사용할 수 없습니다.');
  // 침수 예상 구역은 점수·자료 충족률에 넣지 않는다(weight 0, available false). 근거 표시용 항목만 덧붙인다.
  if (flood?.ok && flood.inZone) factors.push({ id: 'flood', label: '침수 예상 구역', value: `${flood.depthLabel ?? '깊이 미상'} · ${(flood.kinds ?? []).join('·') || '홍수위험지도'}`, score: null, weight: 0, available: false,
    detail: `${flood.source ?? '홍수위험지도'} · 최악을 가정한 범위라 비가 시간당 ${FLOOD_ZONE_POLICY.rainMm}mm 이상일 때만 단계를 한 번 올림. 서울 실제 침수흔적 검증: 구역(면적 4.9%)에 실제 침수의 31.5%` });
  const floodZone = flood?.ok && flood.inZone ? { depthLabel: flood.depthLabel ?? '깊이 미상', kinds: flood.kinds ?? [], raised: floodRaise && level === '경계', source: flood.source ?? '홍수위험지도' } : undefined;
  return { score, level, coverage: Math.round(coverage * 100), engine: RISK_POLICY.version, evaluatedAt: new Date(now).toISOString(), factors, actions, limitations, references: RISK_REFERENCES, ...(floodZone ? { floodZone } : {}),
    reason: `${level === '판단 보류' ? '자료 부족으로 판단을 보류합니다.' : `현재 판단은 ‘${level}’ 단계입니다.`} ${factors.filter(f => f.available).map(f => `${f.label} ${f.value}`).join(' · ') || '유효 관측자료를 기다리고 있습니다.'}` };
}
