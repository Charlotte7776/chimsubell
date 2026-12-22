export type DemoState = '평상시' | '호우주의보' | '침수위험' | '도로 통제' | 'GPS 권한 거부' | '네트워크 연결 끊김' | '대피경로 재탐색' | '과거 사건: 오송' | '과거 사건: 거제';

export interface UserLocation {
  lat: number;
  lng: number;
  address: string;
}

export interface WeatherData {
  currentRainfall: number;
  expectedRainfall1h: number;
  riverLevel: number;
  // '안전' is a legacy internal bin; the UI labels it below the attention threshold.
  riverLevelStatus: '안전' | '관심' | '주의' | '경계' | '위험';
}

export interface RiskZone {
  id: string;
  type: '침수' | '통제' | '지하차도';
  name: string;
  lat: number;
  lng: number;
  radius?: number;
  description: string;
  source?: string;
  observedAt?: string;
  expiresAt?: string;
  severity?: 'warning' | 'blocked';
  geometry?: Array<{ lat: number; lng: number }>;
  geometryKind?: 'point' | 'line' | 'polygon';
  approximate?: boolean;
  // Original GeoJSON preserves polygon holes and multiple disconnected areas.
  footprint?: import('geojson').LineString | import('geojson').MultiLineString | import('geojson').Polygon | import('geojson').MultiPolygon;
}

export interface Shelter {
  operationalEvidence?: import('./domain/operations').FacilityCheck;
  id: string;
  name: string;
  address?: string;
  province?: string;
  district?: string;
  distance: number;
  estimatedTimeWalk: number;
  estimatedTimeDrive: number;
  capacity?: number;
  capacityAvailable: boolean;
  isHigherGround: boolean;
  wheelchairAccessible: boolean;
  status: '운영중' | '혼잡' | '폐쇄' | '운영정보 미제공';
  phone: string;
  // 11-12 번호 출처(등록 명단에 번호가 없어 카카오 장소 정보에서 찾은 경우).
  phoneSource?: string;
  lat: number;
  lng: number;
  source?: string;
}

export interface RouteInfo {
  type: '도보' | '자동차';
  distance: number;
  duration: number;
  avoidedHazards: number;
  isSafe: boolean;
}

export interface AIRiskAnalysis {
  score: number | null;
  reason: string;
  level?: '낮음' | '주의' | '경계' | '위험' | '판단 보류';
  coverage?: number;
  engine?: string;
  evaluatedAt?: string;
  factors?: RiskFactor[];
  actions?: string[];
  limitations?: string[];
  references?: RiskReference[];
  /* 11-23 홍수위험지도 침수 예상 구역(올리기 전용). raised: 이 자료 때문에 단계가 올라갔는지. */
  floodZone?: { depthLabel: string; kinds: string[]; raised: boolean; source: string };
}

/* 11-23 홍수위험지도(100년 빈도) 판정 결과. covered:false 는 '자료 없는 지역'(안전이 아님). */
export interface LiveFloodZone {
  ok: boolean;
  covered?: boolean;
  inZone?: boolean;
  depthCode?: string;
  depthLabel?: string;
  minDepthM?: number;
  kinds?: string[];
  frequency?: number;
  source?: string;
  sourceUrl?: string;
}

export interface RiskReference {
  id: string;
  label: string;
  role: '공식 기준 참고' | '실제 사례' | '시범 정책';
  detail: string;
  url?: string;
}

export interface RiskFactor {
  id: string;
  label: string;
  value: string;
  score: number | null;
  weight: number;
  available: boolean;
  detail: string;
}

export interface MockData {
  userLocation: UserLocation;
  weather: WeatherData;
  riskZones: RiskZone[];
  shelters: Shelter[];
  routes: RouteInfo[];
  lastUpdated: string;
  aiAnalysis: AIRiskAnalysis;
}

export interface ServiceStatus {
  weather: boolean;
  radar: boolean;
  river: boolean;
  kakaoMap: boolean;
  kakaoMobility: boolean;
  shelter: boolean;
  traffic: boolean;
}

export interface LiveWeather {
  ok: boolean;
  diagnostics?: import('./server/providerDiagnostics').ProviderDiagnostic[];
  source?: string;
  observedAt?: string;
  forecastAt?: string | null;
  forecastIssuedAt?: string | null;
  forecastAmount?: import('./domain/forecastAmount').ForecastAmount;
  currentRainfall?: number;
  expectedRainfall1h?: number | null;
  temperature?: number;
  humidity?: number;
  windSpeed?: number;
  hourly?: Array<{ at: string; rainfall: number | null; amount?: import('./domain/forecastAmount').ForecastAmount }>;
  message?: string;
}

export interface LiveRiver {
  ok: boolean;
  source?: string;
  stationCode?: string;
  stationName?: string;
  address?: string;
  distanceKm?: number;
  observedAt?: string;
  waterLevel?: number;
  status?: WeatherData['riverLevelStatus'];
  thresholdAvailable?: boolean;
  // Proximity alone is not evidence of a shared catchment.
  basinMatched?: boolean;
  warningLevel?: number | null;
  coordinates?: { lat: number; lng: number };
  riverName?: string;
  fetchedAt?: string;
  transport?: 'standard-api' | 'nakdong-public';
  sourceUrl?: string;
  fallbackReason?: string;
  thresholds?: { attention: number | null; warning: number | null; alarm: number | null; severe: number | null };
  thresholdValidation?: 'verified' | 'missing' | 'invalid-order';
  thresholdEvidence?: {
    source: 'standard-api-metadata' | 'nakdong-public-chart' | 'nakdong-public-map';
    sourceUrl: string;
    fetchedAt: string;
    reason: string;
    originalMapThresholds?: { attention: number | null; warning: number | null; alarm: number | null; severe: number | null };
  };
  basinVerification?: { status: 'matched' | 'unverified' | 'outside' | 'invalid'; reason: string; sourceUrl?: string; basinId?: string };
  /* 11-19 표준유역 참고(올리기 전용). 관측소 전용 유역 근거가 아니다. */
  standardWatershed?: { basinId: string; basinName: string; sourceUrl: string; reason: string };
  measurementQuality?: 'raw-realtime';
  message?: string;
}

export interface LiveRadar {
  ok: boolean;
  diagnostics?: import('./server/providerDiagnostics').ProviderDiagnostic[];
  refreshAttempts?: import('./server/providerDiagnostics').ProviderDiagnostic[];
  retryCount?: number;
  usingLastValid?: boolean;
  latestAttemptOk?: boolean;
  lastAttemptAt?: string;
  dataAvailable?: boolean;
  source?: string;
  connected?: boolean;
  receivedAt?: string;
  observedAt?: string;
  unit?: string;
  accumulationMinutes?: number;
  width?: number | null;
  height?: number | null;
  message?: string;
}

export interface LiveShelters {
  ok: boolean;
  source?: string;
  totalCount?: number;
  fetchedAt?: string;
  items?: Shelter[];
  message?: string;
}

export interface LiveSnapshot {
  location: UserLocation;
  weather: LiveWeather;
  river: LiveRiver;
  radar: LiveRadar;
  shelters: LiveShelters;
  traffic?: LiveTraffic;
  risk?: AIRiskAnalysis;
  updatedAt: string;
}

export interface LiveTraffic {
  ok: boolean;
  source?: string;
  fetchedAt?: string;
  totalCount?: number;
  items?: RiskZone[];
  omittedCount?: number;
  message?: string;
}

export interface LiveSourceValues {
  location: UserLocation;
  weather: LiveWeather;
  river: LiveRiver;
  radar: LiveRadar;
  shelters: LiveShelters;
  traffic: LiveTraffic;
}
export type LiveSource = keyof LiveSourceValues;
export type LiveLoadingSources = Record<LiveSource, boolean>;
export type LiveSourceUpdate = { [K in LiveSource]: {
  type: 'source'; source: K; data: LiveSourceValues[K]; at: string;
} }[LiveSource];
export type LiveUpdate = LiveSourceUpdate
  | { type: 'start'; location: Pick<UserLocation, 'lat' | 'lng'>; at: string }
  | { type: 'complete'; at: string };

export interface ShelterRecommendation {
  shelter: Shelter;
  rank: number;
  score: number;
  eligible: boolean;
  label: '1차 추천' | '후보' | '제외';
  reasons: string[];
  requiredChecks: string[];
}

export interface RouteSafetyCheck {
  id: 'candidate' | 'traffic' | 'overlap' | 'underpass' | 'geometry' | 'facility';
  label: string;
  status: 'pass' | 'blocked' | 'unknown';
  detail: string;
}

export interface RouteCandidate {
  inventoryMatches?: Array<{id:string;name:string;quality:string}>;
  id: string;
  distanceKm: number;
  durationMinutes: number;
  path: Array<{ lat: number; lng: number }>;
  roadNames: string[];
  guides: Array<{ lat: number; lng: number; instruction: string }>;
  hazardIds: string[];
  reasons: string[];
  status: 'candidate' | 'blocked' | 'unverified';
  roadSegments?: RouteRoadSegment[];
  geometryIssues?: string[];
  segmentChecks?: RouteSegmentCheck[];
}

export interface RouteRoadSegment {
  id: string; // Internal response index, NOT an official road/link identifier.
  name: string;
  sectionIndex: number;
  roadIndex: number;
  path: Array<{lat:number;lng:number}>;
}
export interface RouteSegmentCheck {
  segmentId: string;
  roadName: string;
  pointCount: number;
  hazardIds: string[];
  status: 'non-overlap' | 'blocked' | 'unverified';
  underpassByName: boolean;
  scope: 'provider-road' | 'legacy-polyline' | 'access-connector';
}

export interface LiveRoute {
  operationsRevision?: number;
  inventoryEvidence?: { sourceUrl:string; referenceDate:string; listedUnderpasses:number; complete:false };
  source: string;
  distanceKm: number;
  durationMinutes: number;
  path: Array<{ lat: number; lng: number }>;
  status: 'candidate' | 'blocked' | 'unverified' | 'unavailable';
  message: string;
  checkedAt: string;
  expiresAt: string;
  selectedId?: string;
  candidates: RouteCandidate[];
  avoidedHazards: number;
  hazards: RiskZone[];
  limitations: string[];
  safetyGrade?: '조건부 통과' | '안내 보류' | '차단';
  safetyChecks?: RouteSafetyCheck[];
  demo?: boolean;
  destination?: { lat: number; lng: number };
  /** 12-03 회피 경로: 모든 후보가 막혀 경유지로 다시 찾은 경우. */
  detour?: { via: Array<{ lat: number; lng: number }>; avoided: string[]; extraMinutes?: number };
}
