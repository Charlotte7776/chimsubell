import 'dotenv/config';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessRisk, isFresh, usableRain, usableTraffic, routeRainRisk, RISK_POLICY } from './src/domain/risk';
import {DiagnosticClient,DiagnosticJournal,ProviderFailure,LiveSourceDeadline,sourceDeadlineDiagnostic} from './src/server/providerDiagnostics';
import {WeatherFeeds} from './src/server/weatherFeeds';
import {NationalService} from './src/server/nationalService';
import {OfficialAlerts} from './src/server/officialAlerts';
import {ShelterOpeningSync} from './src/server/shelterOpenings';
import {ShelterPhones} from './src/server/shelterPhones';
import {ShelterAddresses} from './src/server/shelterAddresses';
import {AlertPlaceStore,extractAlertPlaces,regionHint,searchQueries,acceptMatch,PINNABLE,type GeoCandidate} from './src/server/alertPlaces';
import {NationalLiveFeed} from './src/server/nationalLive';
import {IncidentStore} from './src/server/incidentStore';
import {alertCandidates,rainCandidates,reportCandidates,warningCandidates} from './src/domain/incidentRules';
import {regionAtReference,queryRegion} from './src/domain/nationalRegions';
import {RegionAt} from './src/server/regionAt';
import {validateShelterRecords,shelterRecordId} from './src/domain/nationalShelters';
import {RadarFeed} from './src/server/radarFeed';
import {parseShelterPage} from './src/server/shelterPage';
import { RiverProvider } from './src/server/riverProvider';
import { verifiedRiverBasins, riverBasinReviewNotes } from './src/server/riverBasins';
import { LiveHub } from './src/server/liveHub';
import { parseKakaoRoutes } from './src/server/kakaoRoutes';
import { distanceMeters, selectRoute, activeHazards } from './src/domain/routing';
import { fetchWalkRoute, WALK_POLICY } from './src/server/walkRoute';
import { checkWalkRoute } from './src/domain/walkRouteCheck';
import { findDetour, walkBlockers, walkScore, walkDetourInfo, routeBlockers, underpassBlockers } from './src/domain/detour';
import { parseTrafficXml } from './src/domain/traffic';
import type { LiveRoute, LiveSnapshot, LiveTraffic, RouteCandidate } from './src/types';
import { DailyBudget, RequestWindow, eventLimit, type Provider } from './src/server/limits';
import { SharedCache, SHARED_CACHE_POLICY, addressKey } from './src/server/sharedCache';
import {ReportMediaStore} from './src/server/reportMediaStore';
import { OperationsStore } from './src/server/operationsStore';
import { createOperationsRouter } from './src/server/operationsRouter';
import { inspectRouteInventory, validInventory, type UnderpassInventory } from './src/domain/routeInventory';
import { FacilityLookup } from './src/server/facilityLookup';
import { RiverWatch } from './src/server/riverWatch';
import { floodForecastCandidates, riverGaugeCandidates } from './src/domain/riverIntake';
import { applyFacilityRouteGate } from './src/domain/operations';
import { buildShelterContext, RiverTrend } from './src/domain/shelterContext';
import { floodAlertsOnly, alertRegionFor } from './src/domain/officialAlertFeed';
import { aiDismissed, alertCheck } from './src/domain/alertRelevance';
import { watchLevel, watchPoint } from './src/domain/riskWatch';
import { camerasNear, camerasWithin } from './src/server/itsCctv';
import { PATROL_POLICY, patrolOrder } from './src/domain/cctvPatrol';
import { FloodZoneIndex } from './src/server/floodZones';
import { FloodGridIndex, parseOverlayBox } from './src/server/floodGrid';
import { encodePng } from './src/server/png';
import { WatershedIndex } from './src/server/watershedIndex';
import { setNationalWatershedIndex } from './src/server/standardWatersheds';
import type { LiveAlertItem } from './src/domain/nationalOverview';

const projectDirectory = dirname(fileURLToPath(import.meta.url));
const sharedEnvironmentDirectory = resolve(projectDirectory, '..', '..');
const shelterCachePath = resolve(process.env.CACHE_DIR || resolve(sharedEnvironmentDirectory, '.cache'), 'safetydata-shelters.json');
// 재난문자 마지막 정상 수신본. 재시작·한도 초과 중에도 화면에 '최근 수신 ○시' 자료를 보여 주기 위해 보관한다.
const alertSnapshotPath = resolve(process.env.CACHE_DIR || resolve(sharedEnvironmentDirectory, '.cache'), 'official-alerts-last.json');
const alertPlacesPath = resolve(process.env.CACHE_DIR || resolve(sharedEnvironmentDirectory, '.cache'), 'alert-places.v1.json');
// 11-23 홍수위험지도 원본 SHP 폴더(공개 폴더가 아님). 운영은 /data/cache/floodmap 에 시군구 파일을 올려 둔다.
const floodMapDirectory = process.env.FLOODMAP_DIR || resolve(process.env.CACHE_DIR || resolve(sharedEnvironmentDirectory, '.cache'), 'floodmap');
// 11-23 전국 표준유역(WAMIS 850개): 하천 수위 '올리기 전용' 판정을 전국으로. 원본은 서버 캐시 폴더(공개 폴더 아님).
const wamisDirectory = process.env.WAMIS_DIR || resolve(process.env.CACHE_DIR || resolve(sharedEnvironmentDirectory, '.cache'), 'wamis');
WatershedIndex.open(wamisDirectory).then(index => { setNationalWatershedIndex(index); console.log(`전국 표준유역 ${index.size}개 불러옴`); })
  .catch(() => console.log(`전국 표준유역 없음(${wamisDirectory}) · 거제 사등천 참고만 사용`));
// 전국 칸 색인(flood-index.v1.bin)이 있으면 그것을, 없으면 폴더의 시군구 SHP를 직접 읽는다.
type FloodLookup = { loaded: number; lookup(lat: number, lng: number): ReturnType<FloodZoneIndex['lookup']>; grid?: FloodGridIndex };
const floodZonesReady: Promise<FloodLookup> = FloodGridIndex.open(resolve(floodMapDirectory, 'flood-index.v1.bin'))
  .then(grid => { console.log(`홍수위험지도 전국 색인 불러옴 · 칸 묶음 ${grid.tiles}개`); return { loaded: grid.tiles, lookup: (lat: number, lng: number) => grid.lookup(lat, lng), grid }; })
  .catch(() => new FloodZoneIndex().load(floodMapDirectory).then(index => { console.log(`홍수위험지도 ${index.loaded}개 층 불러옴 (${floodMapDirectory})`); return index; }));

dotenv.config({ path: resolve(sharedEnvironmentDirectory, '.env') });
dotenv.config({ path: resolve(sharedEnvironmentDirectory, '.env.kakao') });

const app = express();
const port = Number(process.env.PORT || 3000);
const isProduction = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
const apiBudget = new DailyBudget(resolve(dirname(shelterCachePath), 'api-daily-budget.json'));
const providerJournal = new DiagnosticJournal(resolve(dirname(shelterCachePath),'provider-diagnostics'));
const weatherFeeds = new WeatherFeeds(new DiagnosticClient(async source=>{if(isProduction||process.env.NATIONAL_LIVE_ENABLED==='1')await apiBudget.reserve(source);},providerJournal.record),{
  weatherKey:()=>normalizedPublicDataKey(requiredKey('KMA_SERVICE_KEY')),radarKey:()=>requiredKey('KMA_API_HUB_AUTH_KEY'),
  grid:point=>regionAtReference(point)||toKmaGrid(point),base:formatKstBaseDateTime,
});
const radarFeed = new RadarFeed(timeoutMs => weatherFeeds.radar(timeoutMs));
// 11-24 부하 시험: 같은 기상청 격자(5km)는 10분, 같은 약 100m 주소는 하루 동안 함께 쓴다(src/server/sharedCache.ts).
const weatherShare = new SharedCache<Awaited<ReturnType<WeatherFeeds['weather']>>>(SHARED_CACHE_POLICY.weatherTtlMs, SHARED_CACHE_POLICY.weatherMax);
const addressShare = new SharedCache<string>(SHARED_CACHE_POLICY.addressTtlMs, SHARED_CACHE_POLICY.addressMax);
// 11-24 부하 시험: 시연용 동시 24건·접속 주소 5,000개가 초당 40명부터 요청을 거절했다(CPU·메모리는 여유). 운영 규모로 올린다.
const requestWindow = new RequestWindow(50_000);
const MAX_ACTIVE_API_REQUESTS = Number(process.env.RAINPATH_MAX_ACTIVE_API) || 200;
let activeApiRequests = 0;
// Production container is reachable only through the one Caddy proxy.
if (isProduction) app.set('trust proxy', 1);

app.disable('x-powered-by');
const smallJson=express.json({limit:'100kb'});
// 12-07 CCTV 판독은 화면 최대 4장(지금 1 + 연속 2 + 도로 확대 1, 장당 90KB 이하)을 보내므로 판독 경로만 450KB.
const cctvJson=express.json({limit:'450kb'});
app.use((req,res,next)=>{const p=req.path.toLowerCase().replace(/\/+$/,'');return p==='/api/reports/v2'?next():p==='/api/operator/cctv/judge'||p==='/api/demo/cctv/judge'?cctvJson(req,res,next):smallJson(req,res,next);});
const operationsStore = new OperationsStore(resolve(process.env.OPERATIONS_DIR || dirname(shelterCachePath), 'operations.v1.json'));
const reportMediaStore=new ReportMediaStore(operationsStore);
// Data retention maintenance, not an operational soak-test or external monitor.
const purgeOperations=()=>reportMediaStore.purgeRetainedRecords().catch(()=>console.warn('Operations retention maintenance failed; inspect the protected store.'));
void purgeOperations();setInterval(()=>void purgeOperations(),3600000).unref();
// 11-01 관제 P2: 사건·일지 저장소(제보 저장소와 같은 폴더). 자동 접수는 아래 refreshIncidents 가 5분마다·조회 때 수행.
const incidentStore=new IncidentStore(resolve(process.env.OPERATIONS_DIR || dirname(shelterCachePath), 'incidents.v1.json'));
let incidentsRefreshedAt=0;
// 11-11 제보→관제 종단: 만료 제보는 사건으로 올리지 않고, 위치 좌표를 지역란에 남긴다.
const reportIntakeRows=(reports:ReadonlyArray<{id:string;type:string;observedAt:string;description:string;state:string;expiresAt:string;lat:number;lng:number}>,now=Date.now())=>
  reports.filter(r=>Date.parse(r.expiresAt)>now).map(r=>({id:r.id,type:r.type,observedAt:r.observedAt,description:r.description,state:r.state,regionName:`제보 좌표 ${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}`}));
// 제보는 외부 API를 부르지 않으므로 120초 제한 없이 즉시 사건으로 접수한다.
async function intakeReports(){const ops=await operationsStore.operatorSnapshot().catch(()=>null);if(ops)await incidentStore.upsertAuto(reportCandidates(reportIntakeRows(ops.reports)));}
async function refreshIncidents(){
  const now=Date.now();if(now-incidentsRefreshedAt<120_000)return;incidentsRefreshedAt=now;
  const [rain,warnings,alerts,ops,river]=await Promise.all([nationalLiveFeed.readRain(),nationalLiveFeed.readWarnings(),officialAlerts.readAll(),operationsStore.operatorSnapshot().catch(()=>null),riverWatch.readAll()]);
  // 11-24 점검: 오래된 특보로 사건을 만들지 않고(받은 상태만), 재난문자는 AI가 '침수 무관'으로 본 문자를 뺀다.
  const intakeAlerts=alertPlaces.attach(alerts.items).filter(a=>!aiDismissed(a)); // 11-24: 시민 1차 경보·지도와 같은 판정(확실한 침수 말은 유지)
  const candidates=[...rainCandidates(rain.districts),...warningCandidates(warnings.state==='received'?warnings.items:[]),...alertCandidates(intakeAlerts),...reportCandidates(reportIntakeRows(ops?.reports??[],now)),
    ...riverGaugeCandidates(river.gauges),...floodForecastCandidates(river.forecasts)];
  await incidentStore.upsertAuto(candidates);
  const riverFeed=river.state==='received'&&river.forecastState==='unavailable'?{state:'partial',code:'FLOOD_FORECAST_FETCH'}:river;
  for(const [name,feed] of [['전국 강수',rain],['특보 현황',warnings],['재난문자',alerts],['하천 수위·홍수특보',riverFeed]] as const)await incidentStore.recordFeed(name,feed.state,feed.state==='received'?'':(feed as {code?:string}).code??'');
  // 11-12 재난문자 '대피소 개방' → 등록 시설 확인 기록(앱 시설 카드에 표시). 실패해도 사건 접수에는 영향 없음.
  await shelterOpenings.sync(alerts.items,()=>fetchAllShelters().then(d=>d.items),check=>operationsStore.saveFacility(check)).catch(()=>console.warn('Shelter opening sync failed; next cycle retries.'));
}
app.use('/api', createOperationsRouter(operationsStore, {
  publicOrigin: process.env.PUBLIC_ORIGIN || (process.env.DOMAIN ? 'https://' + process.env.DOMAIN : `http://localhost:${port}`),
  operatorToken: process.env.RAINPATH_OPERATOR_TOKEN, mediaStore:reportMediaStore,
  incidents:incidentStore, refreshIncidents, intakeReports,
  facilityChecks:incident=>facilityLookup.forIncident(incident),
  previewAlertPlaces:async(text:string,regions:string[])=>{const got=await extractAlertPlaces(text);if(!got)return null;const places=got.places;
    const hint=regionHint(regions,text);
    for(const p of places){if(!PINNABLE.has(p.kind))continue;for(const q of searchQueries(p.name,hint)){const g=(await geocodePlace(q).catch(()=>[])).find((c:GeoCandidate)=>(!hint||c.address.includes(hint))&&acceptMatch(p.name,c.placeName));if(g){Object.assign(p,{lat:g.lat,lng:g.lng,address:g.address,matched:g.placeName});break;}}}
    return places;},
}));
if(process.env.RAINPATH_OPERATOR_TOKEN&&process.env.NATIONAL_LIVE_ENABLED==='1')setInterval(()=>void refreshIncidents().catch(()=>console.warn('Incident auto-intake refresh failed; next cycle retries.')),5*60_000).unref();
app.use('/api', (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  if (!isProduction || !['/live', '/directions','/national/region','/shelter-context','/flood-zone/overlay','/walk-route','/region-at'].includes(request.path)) return next();
  // 12/15 행사 날만 10배(현장 체험, 한 IP 공유).
  const limit = request.path === '/directions' || request.path === '/walk-route' ? eventLimit(12,120) : eventLimit(36,360);
  if (!requestWindow.allow(`${request.ip}:${request.path}`, limit)) {
    response.set('Retry-After', '60');
    return response.status(429).json({ ok: false, message: '요청이 많습니다. 1분 뒤 다시 시도하세요.' });
  }
  if (activeApiRequests >= MAX_ACTIVE_API_REQUESTS) return response.status(503).json({ ok: false, message: '시연 서버가 사용 중입니다. 잠시 뒤 다시 시도하세요.' });
  activeApiRequests++;
  let released = false;
  const release = () => { if (!released) { released = true; activeApiRequests--; } };
  response.once('finish', release);
  response.once('close', release);
  next();
});

type Coordinates = { lat: number; lng: number };

const cache = new Map<string, { expiresAt: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
async function singleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
  if(pending.has(key)) return pending.get(key) as Promise<T>;
  const promise=task();pending.set(key,promise);
  try{return await promise;}finally{pending.delete(key);}
}

function cached<T>(key: string): T | undefined {
  const item = cache.get(key);
  if (!item || item.expiresAt < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return item.value as T;
}

function remember<T>(key: string, value: T, ttlMs: number): T {
  if(cache.size>=500)cache.delete(cache.keys().next().value!);
  cache.set(key, { expiresAt: Date.now() + ttlMs, value });
  return value;
}

function readCoordinates(query: Record<string, unknown>): Coordinates {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32 || lat > 39 || lng < 124 || lng > 132) {
    throw new Error('대한민국 범위의 올바른 위도·경도가 필요합니다.');
  }
  return { lat, lng };
}

function requiredKey(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name}가 설정되지 않았습니다.`);
  return value;
}

function normalizedPublicDataKey(value: string): string {
  if (!/%[0-9a-f]{2}/i.test(value)) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function formatKstBaseDateTime(cutoffMinute: number) {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  if (kst.getUTCMinutes() < cutoffMinute) kst.setUTCHours(kst.getUTCHours() - 1);
  const year = kst.getUTCFullYear();
  const month = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  const hour = String(kst.getUTCHours()).padStart(2, '0');
  return { baseDate: `${year}${month}${day}`, baseTime: `${hour}00` };
}

function toKmaGrid({ lat, lng }: Coordinates) {
  const RE = 6371.00877;
  const GRID = 5.0;
  const SLAT1 = 30.0;
  const SLAT2 = 60.0;
  const OLON = 126.0;
  const OLAT = 38.0;
  const XO = 43;
  const YO = 136;
  const DEGRAD = Math.PI / 180.0;
  const re = RE / GRID;
  const slat1 = SLAT1 * DEGRAD;
  const slat2 = SLAT2 * DEGRAD;
  const olon = OLON * DEGRAD;
  const olat = OLAT * DEGRAD;
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);
  let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let theta = lng * DEGRAD - olon;
  if (theta > Math.PI) theta -= 2.0 * Math.PI;
  if (theta < -Math.PI) theta += 2.0 * Math.PI;
  theta *= sn;
  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5),
  };
}

async function requestJson(url: URL, provider: Provider, options?: RequestInit, timeoutMs = 25_000) {
  if (isProduction) await apiBudget.reserve(provider);
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (response.status === 401 && ['location', 'directions'].includes(provider)) throw new Error('카카오 인증키 또는 서버 허용 IP 설정을 확인해 주세요.');
  if (!response.ok) throw new Error(`외부 API 응답 오류 (${response.status})`);
  return response.json();
}

async function fetchWeather(coords: Coordinates) {
  const grid = regionAtReference(coords) || toKmaGrid(coords);
  // 12-09: 다음 1시간 예보의 대상 시각(정각)이 지났으면 캐시를 버리고 다시 받는다(정각 직후 '예보 미확인' 공백 방지).
  return weatherShare.get(`${grid.nx},${grid.ny}`, () => weatherFeeds.weather(coords), (value, now) => { const at = Date.parse(String((value as { forecastAt?: string | null }).forecastAt ?? '')); return !Number.isFinite(at) || at > now; });
}

function dmsToDecimal(value: string): number {
  const parts = value.trim().split('-').map(Number);
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return Number.NaN;
  return parts[0] + parts[1] / 60 + parts[2] / 3600;
}

function distanceKm(a: Coordinates, b: Coordinates) {
  const toRad = (degree: number) => degree * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

type SafetyDataShelterRecord = {
  ARCD?: string | number;
  ACMDFCLTY_SN?: string | number;
  VT_ACMDFCLTY_NM?: string;
  DTL_ADRES?: string;
  RN_DTL_ADRES?: string;
  KOREAN_CTPRVN_NM?: string;
  SGG_RN?: string;
  LA?: string | number;
  LO?: string | number;
  VT_ACMD_PSBL_NMPR?: string | number;
  FCLTY_AR?: string | number;
};

type ShelterBase = {
  id: string;
  name: string;
  address: string;
  province: string;
  district: string;
  lat: number;
  lng: number;
  capacity: number;
  areaSquareMeters: number | null;
};

type ShelterDiskCache = {
  fetchedAt: string;
  totalCount: number;
  items: ShelterBase[];
  archive?: boolean;
};

const SHELTER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeShelter(record: SafetyDataShelterRecord): ShelterBase | null {
  const lat = Number(record.LA);
  const lng = Number(record.LO);
  const name = String(record.VT_ACMDFCLTY_NM ?? '').trim();
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32 || lat > 39 || lng < 124 || lng > 132) return null;
  const capacity = Number(record.VT_ACMD_PSBL_NMPR);
  const area = Number(record.FCLTY_AR);
  return {
    id: shelterRecordId(record),
    name,
    address: String(record.RN_DTL_ADRES || record.DTL_ADRES || '').trim(),
    province: String(record.KOREAN_CTPRVN_NM ?? '').trim(),
    district: String(record.SGG_RN ?? '').trim(),
    lat,
    lng,
    capacity: Number.isFinite(capacity) ? capacity : 0,
    areaSquareMeters: Number.isFinite(area) ? area : null,
  };
}

async function readShelterDiskCache(): Promise<ShelterDiskCache | undefined> {
  try {
    const parsed = JSON.parse(await readFile(shelterCachePath, 'utf8')) as ShelterDiskCache;
    if (!isFresh(parsed.fetchedAt,SHELTER_CACHE_TTL_MS/60000) || !Array.isArray(parsed.items)) return undefined;
    if(parsed.items.some(item=>!item||!/^\d+:\d+$/.test(item.id)||typeof item.name!=='string'||!Number.isFinite(item.lat)||item.lat<32||item.lat>39||!Number.isFinite(item.lng)||item.lng<124||item.lng>132))return undefined;
    if(new Set(parsed.items.map(i=>i.id)).size!==parsed.items.length)return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

async function fetchShelterPage(pageNo: number) {
  const serviceKey = normalizedPublicDataKey(requiredKey('SAFETYDATA_SERVICE_KEY'));
  const url = new URL('https://www.safetydata.go.kr/V2/api/DSSP-IF-10945');
  url.searchParams.set('serviceKey', serviceKey);
  url.searchParams.set('numOfRows', '1000');
  url.searchParams.set('pageNo', String(pageNo));
  const json = await requestJson(url, 'shelter');
  return parseShelterPage(json);
}

async function fetchAllShelters(): Promise<ShelterDiskCache> {
  const memory = cached<ShelterDiskCache>('safetydata-shelters');
  if (memory) return memory;

  const disk = await readShelterDiskCache();
  if (disk) return remember('safetydata-shelters', disk, Math.max(1,SHELTER_CACHE_TTL_MS-(Date.now()-Date.parse(disk.fetchedAt))));

  // 11-01: 포털 일일 요청 한도(resultCode 22) 등으로 실시간 목록을 못 받으면 10-21 보관 명단으로 대체한다.
  // 보관 명단은 fetchedAt 이 오래되어 화면에서 '지연·시각 미확인'(stale)으로 표시되며, 1시간 뒤 실시간 재시도한다.
  try { return await fetchAllSheltersLive(); }
  catch (error) {
    const archive = await readShelterArchive();
    if (!archive) throw error;
    console.warn('Shelter live list unavailable; serving the bundled archive list (labelled as archive).');
    return remember('safetydata-shelters', archive, 60 * 60 * 1000);
  }
}
async function readShelterArchive(): Promise<ShelterDiskCache | undefined> {
  try {
    const parsed = JSON.parse(await readFile(resolve(projectDirectory, 'data/shelters-national.json'), 'utf8'));
    if (!Array.isArray(parsed?.items) || typeof parsed.fetchedAt !== 'string' || !Number.isFinite(Date.parse(parsed.fetchedAt))) return undefined;
    const items: ShelterBase[] = [];
    for (const item of parsed.items) {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !Number.isFinite(item.lat) || item.lat < 32 || item.lat > 39 || !Number.isFinite(item.lng) || item.lng < 124 || item.lng > 132) continue;
      items.push({ id: item.id, name: item.name, address: String(item.address ?? ''), province: String(item.province ?? ''), district: String(item.district ?? ''), lat: item.lat, lng: item.lng, capacity: Number.isFinite(item.capacity) ? item.capacity : 0, areaSquareMeters: Number.isFinite(item.areaSquareMeters) ? item.areaSquareMeters : null });
    }
    if (items.length < 1000 || new Set(items.map(i => i.id)).size !== items.length) return undefined;
    return { fetchedAt: parsed.fetchedAt, totalCount: Number(parsed.totalCount) || items.length, items, archive: true };
  } catch { return undefined; }
}
async function fetchAllSheltersLive(): Promise<ShelterDiskCache> {
  const firstPage = await fetchShelterPage(1);
  const pageCount = Math.max(1, Math.ceil(firstPage.totalCount / 1000));
  if(pageCount>20)throw new Error('시설 수집 호출 상한을 초과하여 수신을 보류합니다.');
  const records = [...firstPage.items];
  for (let startPage = 2; startPage <= pageCount; startPage += 4) {
    const pageNumbers = Array.from({ length: Math.min(4, pageCount - startPage + 1) }, (_, index) => startPage + index);
    const pages = await Promise.all(pageNumbers.map(pageNo => fetchShelterPage(pageNo)));
    pages.forEach(page => {if(page.totalCount!==firstPage.totalCount)throw new Error('임시주거시설 페이지별 전체 건수가 달라 수신을 보류합니다.');records.push(...page.items);});
  }

  if(records.length!==firstPage.totalCount)throw new Error('임시주거시설 페이지가 누락·중복되어 수신을 보류합니다.');
  const result: ShelterDiskCache = {
    fetchedAt: new Date().toISOString(),
    totalCount: firstPage.totalCount,
    items: validateShelterRecords(records,firstPage.totalCount).records.map(normalizeShelter).filter((item): item is ShelterBase => Boolean(item)),
  };
  await mkdir(dirname(shelterCachePath), { recursive: true });
  await writeFile(shelterCachePath, JSON.stringify(result), 'utf8');
  return remember('safetydata-shelters', result, SHELTER_CACHE_TTL_MS);
}

async function fetchNearbyShelters(coords: Coordinates) {
  const dataset = await fetchAllShelters();
  const items = dataset.items
    .map(item => ({ ...item, distance: distanceKm(coords, item) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 8)
    .map(item => {
      const addressParts = item.address.split(/\s+/).filter(Boolean);
      return {
        id: item.id,
        name: item.name,
        address: item.address,
        province: item.province || addressParts[0] || '',
        district: item.district || addressParts[1] || '',
        distance: Number(item.distance.toFixed(2)),
        estimatedTimeWalk: Math.max(1, Math.ceil(item.distance / 4.5 * 60)),
        estimatedTimeDrive: Math.max(1, Math.ceil(item.distance / 25 * 60)),
        capacity: item.capacity,
        capacityAvailable: false,
        isHigherGround: false,
        wheelchairAccessible: false,
        status: '운영정보 미제공' as const,
        phone: '',
        lat: item.lat,
        lng: item.lng,
        source: '재난안전데이터 공유플랫폼',
      };
    });

  return {
    source: dataset.archive ? '행정안전부 이재민 임시주거시설 · 보관 명단(2026-10-21 수집) · 실시간 목록 실패' : '행정안전부 이재민 임시주거시설',
    totalCount: dataset.totalCount,
    fetchedAt: dataset.fetchedAt,
    items,
    ...(dataset.archive ? { archive: true, message: '실시간 시설 목록을 받지 못해 2026-10-21 보관 명단을 표시합니다. 최신 등록·개방 여부는 미확인입니다.' } : {}),
  };
}

const riverProvider = new RiverProvider(
  (url, options, timeoutMs) => requestJson(url, 'river', options, timeoutMs),
  () => requiredKey('HRFCO_SERVICE_KEY'),
  verifiedRiverBasins,
  Date.now,
  riverBasinReviewNotes,
);
async function fetchRiver(coords: Coordinates) { return riverProvider.fetch(coords); }

async function fetchLocationName(coords: Coordinates) {
  return addressShare.get(addressKey(coords.lat, coords.lng), () => loadLocationName(coords));
}
async function loadLocationName(coords: Coordinates) {
  const key = requiredKey('KAKAO_REST_API_KEY');
  const url = new URL('https://dapi.kakao.com/v2/local/geo/coord2address.json');
  url.searchParams.set('x', String(coords.lng));
  url.searchParams.set('y', String(coords.lat));
  const json = await requestJson(url, 'location', { headers: { Authorization: `KakaoAK ${key}` } });
  const document = json.documents?.[0];
  const region = [document?.address?.region_1depth_name, document?.address?.region_2depth_name]
    .filter(Boolean)
    .join(' ');
  return region || document?.road_address?.address_name || document?.address?.address_name || '현재 위치';
}

async function fetchRadarStatus() {
  return radarFeed.read();
}

function safeFailure(error: unknown) {
  if(error instanceof ProviderFailure)return {ok:false as const,message:error.message,diagnostics:[error.diagnostic]};
  if(error instanceof LiveSourceDeadline){const diagnostic=sourceDeadlineDiagnostic(error);if(diagnostic){void providerJournal.record(diagnostic);return {ok:false as const,message:error.message,diagnostics:[diagnostic]};}}
  const raw=error instanceof Error?error.message:'데이터를 불러오지 못했습니다.';
  const message=/fetch failed|timeout|aborted|signal/i.test(raw)?'제공기관 응답 지연 또는 네트워크 연결 실패':raw;
  return { ok: false as const, message };
}

// 11-23 UTIC는 응답에 매번 약 7초, 가끔 20초를 넘긴다(운영 측정). 새로 받기가 실패하면 마지막 정상 목록을
// 위험 판단이 허용하는 시간(RISK_POLICY.maxTrafficAgeMinutes, 10분) 안에서만 그대로 쓴다. fetchedAt은 원래 시각 그대로라 오래되면 화면이 "지연"으로 표시한다.
let lastGoodTraffic: LiveTraffic | null = null;
async function fetchTraffic(): Promise<LiveTraffic> {
  const previous=cached<LiveTraffic>('utic-traffic');
  if(previous) return previous;
  // 11-23 2분 캐시가 끝날 때마다 UTIC 응답(약 7초)을 기다리던 것을 없앤다: 마지막 정상 목록이 6분 안이면
  // 그것을 바로 돌려주고 새 목록은 뒤에서 받는다(위험 판단의 도로 자료 허용 10분 안에서만, fetchedAt은 원래 시각).
  if (lastGoodTraffic && isFresh(lastGoodTraffic.fetchedAt, 6)) { if (!trafficRefresh) trafficRefresh = refreshTraffic().catch(() => lastGoodTraffic!).finally(() => { trafficRefresh = null; }); return lastGoodTraffic; }
  return trafficRefresh ?? refreshTraffic();
}
let trafficRefresh: Promise<LiveTraffic> | null = null;
async function refreshTraffic(): Promise<LiveTraffic> {
  try {
    const url=new URL('https://www.utic.go.kr/guide/imsOpenData.do');
    url.searchParams.set('key',requiredKey('UTIC_SERVICE_KEY'));
    if (isProduction) await apiBudget.reserve('traffic');
    const response=await fetch(url,{signal:AbortSignal.timeout(24_000)});
    if(!response.ok) throw new Error(`UTIC 응답 오류 (${response.status})`);
    const body=await response.text();
    if (response.headers.get('content-type')?.includes('json') && /IP|허용|인증/i.test(body)) throw new Error('UTIC 인증키 또는 서버 허용 IP 설정을 확인해 주세요.');
    const parsed=parseTrafficXml(body);
    lastGoodTraffic={ok:true,source:'경찰청 도시교통정보센터 UTIC',fetchedAt:new Date().toISOString(),...parsed};
    return remember('utic-traffic',lastGoodTraffic,120_000);
  } catch (error) {
    if (lastGoodTraffic && isFresh(lastGoodTraffic.fetchedAt, RISK_POLICY.maxTrafficAgeMinutes)) return lastGoodTraffic;
    throw error;
  }
}

const liveHub = new LiveHub({
  weather: coords => fetchWeather(coords).then(value => ({ ok: true, ...value })),
  river: coords => fetchRiver(coords).then(value => ({ ok: true, ...value })),
  location: coords => fetchLocationName(coords).then(address => ({ ...coords, address })),
  radar: () => singleFlight('radar-inflight', fetchRadarStatus).then(value => ({ ok: true, ...value })),
  shelters: coords => singleFlight('shelter-inflight', fetchAllShelters).then(() => fetchNearbyShelters(coords)).then(async value => {
    const withAddress = await shelterAddresses.attach(value.items).catch(() => value.items);
    return { ok: true, ...value, items: await shelterPhones.attach(withAddress).catch(() => withAddress) };
  }),
  traffic: coords => singleFlight('traffic-inflight', fetchTraffic).then(traffic => ({ ...traffic, items: traffic.ok ? traffic.items?.filter(z => distanceMeters(coords, z) <= 5000) : [] })),
}, safeFailure);
async function getSnapshot(coords: Coordinates): Promise<LiveSnapshot> {
  const subscription = liveHub.subscribe(coords, () => {});
  try { return await subscription.completion; } finally { subscription.unsubscribe(); }
}

// 12-03 회피 경로: via(경유지)는 카카오 waypoints("경도,위도|경도,위도", 최대 5개)로 넘기고, 후보 id는 label(DETOUR1…)로 구분한다.
async function routeCandidates(origin:Coordinates,destination:Coordinates,priority='RECOMMEND',via:{lat:number;lng:number}[]=[],label=priority): Promise<RouteCandidate[]> {
  const waypoints=via.slice(0,5).map(p=>`${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join('|');
  const cacheKey=`route:${origin.lng},${origin.lat}:${destination.lng},${destination.lat}:${priority}:${waypoints}:${label}`;
  const previous=cached<RouteCandidate[]>(cacheKey);
  if(previous) return previous;
  const url=new URL('https://apis-navi.kakaomobility.com/v1/directions');
  for(const [key,value] of Object.entries({origin:`${origin.lng},${origin.lat}`,destination:`${destination.lng},${destination.lat}`,priority,alternatives:via.length?'false':'true',road_details:'true',roadevent:'0',avoid:'ferries',summary:'false',...(via.length?{waypoints}:{})})) url.searchParams.set(key,value);
  const json=await requestJson(url,'directions',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}});
  const items=parseKakaoRoutes(json,label);
  return remember(cacheKey,items,120_000);
}

const nationalArchive=await readFile(resolve(projectDirectory,'data/weather-samples.json'),'utf8').then(JSON.parse).catch(()=>[]);
const nationalLive=process.env.NATIONAL_LIVE_ENABLED==='1';
const officialAlerts=new OfficialAlerts({key:()=>nationalLive?process.env.SAFETYDATA_ALERT_SERVICE_KEY:undefined,reserve:()=>apiBudget.reserve('alerts'),
  store:{load:()=>JSON.parse(readFileSync(alertSnapshotPath,'utf8')),
    save:s=>{mkdirSync(dirname(alertSnapshotPath),{recursive:true});const tmp=alertSnapshotPath+'.tmp';writeFileSync(tmp,JSON.stringify(s),{mode:0o600});renameSync(tmp,alertSnapshotPath);}}});
const nationalService=new NationalService({
  ...(nationalLive?{weather:async region=>({ok:true,...await fetchWeather(region)})}:{archive:nationalArchive}),
  facilities:()=>readFile(resolve(projectDirectory,'data/shelters-national.json'),'utf8').then(JSON.parse),
  alerts:officialAlerts,
});
app.get('/api/national/region',async(request,response)=>{
  try{return response.json(await nationalService.read(request.query.code));}
  catch{return response.status(400).json({ok:false,message:'유효한 기상청 지역코드를 선택해 주세요.'});}
});
// 11-01 관제 P1: 전국 상시 수집(AWS 전 지점 60분 강수 + 특보 현황 + 전국 재난문자). 10분 캐시, 지역 판정 아님.
const nationalLiveFeed=new NationalLiveFeed({key:()=>nationalLive?process.env.KMA_API_HUB_AUTH_KEY:undefined,reserve:provider=>apiBudget.reserve(provider),historyPath:resolve(dirname(alertPlacesPath),'rain-history.v1.json')});
// 11-29 관제 '현재 강수' → 최근 12시간 강수(시·군·구 안 AWS 지점 최대 1시간 강수). 지역 전체 강수·침수 판정 아님.
app.get('/api/national/rain-history',async(request,response)=>{
  const region=queryRegion(request.query.code);
  if(!region)return response.status(400).json({ok:false,message:'유효한 기상청 지역코드를 선택해 주세요.'});
  return response.json(await nationalLiveFeed.readRainHistory(region.code.slice(0,5)));
});
// 11-11 하천 실시간 자동 접수(관측소 기준수위 도달·홍수특보). 시민 화면 하천 점수와는 별개.
const riverWatch=new RiverWatch(url=>requestJson(url,'river',undefined,15_000),()=>nationalLive?process.env.HRFCO_SERVICE_KEY:undefined);
// 11-11 AI 재난문자 해석: 카카오 키워드 검색 후보를 돌려준다. 시·군 일치와 이름 일치 검사는 AlertPlaceStore 가 한다.
async function geocodePlace(query:string){
  const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');url.searchParams.set('query',query);url.searchParams.set('size','5');
  const json=await requestJson(url,'location',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}},10_000);
  return (json.documents??[]).map((d:{x?:string;y?:string;address_name?:string;road_address_name?:string;place_name?:string})=>({lat:Number(d.y),lng:Number(d.x),address:String(d.address_name||d.road_address_name||''),placeName:String(d.place_name||'')}))
    .filter((c:{lat:number;lng:number})=>Number.isFinite(c.lat)&&Number.isFinite(c.lng));
}
const alertPlaces=new AlertPlaceStore(alertPlacesPath,geocodePlace);
const shelterOpenings=new ShelterOpeningSync(resolve(dirname(alertPlacesPath),'shelter-openings.v1.json'));
// 11-11 시설 연계: 사건 주변 지하차도·지하주차장 후보(카카오 키워드 반경 검색 + 공식 거제 지하차도 목록).
async function searchFacilities(query:string,near?:{lat:number;lng:number;radius:number}){
  const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');url.searchParams.set('query',query);url.searchParams.set('size','15');
  if(near){url.searchParams.set('x',String(near.lng));url.searchParams.set('y',String(near.lat));url.searchParams.set('radius',String(Math.min(20000,Math.round(near.radius))));url.searchParams.set('sort','distance');}
  const json=await requestJson(url,'location',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}},10_000);
  return (json.documents??[]).map((d:{x?:string;y?:string;address_name?:string;road_address_name?:string;place_name?:string;distance?:string})=>({name:String(d.place_name||''),address:String(d.address_name||d.road_address_name||''),lat:Number(d.y),lng:Number(d.x),...(d.distance?{distanceM:Number(d.distance)}:{}),source:'kakao' as const}));
}
// 11-23 대피시설 주소(원본이 비어 옴 → 카카오 좌표→주소). 키가 없으면 조회하지 않는다.
const shelterAddresses=new ShelterAddresses(resolve(dirname(alertPlacesPath),'shelter-addresses.v1.json'),async(lat,lng)=>{
  if(!process.env.KAKAO_REST_API_KEY)return null;
  const url=new URL('https://dapi.kakao.com/v2/local/geo/coord2address.json');url.searchParams.set('x',String(lng));url.searchParams.set('y',String(lat));
  const json=await requestJson(url,'location',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}},8_000);
  const d=json.documents?.[0];return d?{road:d.road_address?.address_name,lot:d.address?.address_name}:null;
});
// 11-12 대피시설 전화번호(카카오 장소 정보, 시설 좌표 300m·이름 일치만). 키가 없으면 조회하지 않는다.
const shelterPhones=new ShelterPhones(resolve(dirname(alertPlacesPath),'shelter-phones.v1.json'),async(query,near)=>{
  if(!process.env.KAKAO_REST_API_KEY)return [];
  const url=new URL('https://dapi.kakao.com/v2/local/search/keyword.json');url.searchParams.set('query',query);url.searchParams.set('size','5');
  url.searchParams.set('x',String(near.lng));url.searchParams.set('y',String(near.lat));url.searchParams.set('radius',String(near.radius));url.searchParams.set('sort','distance');
  const json=await requestJson(url,'location',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}},8_000);
  return (json.documents??[]).map((d:{place_name?:string;phone?:string;distance?:string})=>({name:String(d.place_name||''),phone:String(d.phone||''),...(d.distance?{distanceM:Number(d.distance)}:{})}));
});
let officialUnderpassCache:Promise<Array<{name:string;region:string;lat:number;lng:number}>>|null=null;
const facilityLookup=new FacilityLookup({search:searchFacilities,alertPlaces:id=>alertPlaces.peek(id),
  officialUnderpasses:()=>officialUnderpassCache??=readFile(resolve(projectDirectory,isProduction?'dist/data/underpass-inventory.v1.json':'public/data/underpass-inventory.v1.json'),'utf8')
    .then(text=>{const inv=JSON.parse(text) as UnderpassInventory;return validInventory(inv)?inv.items.filter(i=>i.quality==='endpoint-approximation').map(i=>({name:i.name,region:'경상남도 거제시',lat:i.start.lat,lng:i.start.lng})):[];}).catch(()=>[])});
app.get('/api/national/overview',async(_request,response)=>{
  const [rain,warnings,alerts]=await Promise.all([nationalLiveFeed.readRain(),nationalLiveFeed.readWarnings(),officialAlerts.readAll()]);
  alertPlaces.schedule(alerts.items);
  return response.json({checkedAt:new Date().toISOString(),rain,warnings,alerts:{...alerts,items:alertPlaces.attach(alerts.items.slice(0,200))}});
});
// 11-01 홈·관제 화면용 재난문자만 조회. 기상·시설 조회 없이 OfficialAlerts 의 1분 캐시를 그대로 쓴다.
app.get('/api/alerts',async(request,response)=>{
  const region=queryRegion(request.query.code);
  if(!region)return response.status(400).json({ok:false,message:'유효한 기상청 지역코드를 선택해 주세요.'});
  const alerts=await officialAlerts.read(region);
  alertPlaces.schedule(alerts.items);
  return response.json({region:{code:region.code,name:region.name},checkedAt:new Date().toISOString(),alerts:{...alerts,items:alertPlaces.attach(alerts.items)}});
});
// 11-24 GPS 좌표 → 실제 행정경계의 시·군·구(재난문자 조회 지역). 키가 없거나 실패하면 code:null(화면이 근처 대표 지점으로 대체).
const regionAt=new RegionAt(async(lat,lng)=>{
  if(!process.env.KAKAO_REST_API_KEY)throw Error('NO_KEY');
  const url=new URL('https://dapi.kakao.com/v2/local/geo/coord2regioncode.json');url.searchParams.set('x',String(lng));url.searchParams.set('y',String(lat));
  const json=await requestJson(url,'location',{headers:{Authorization:`KakaoAK ${requiredKey('KAKAO_REST_API_KEY')}`}},8_000);
  return Array.isArray(json.documents)?json.documents:[];
});
app.get('/api/region-at',async(request,response)=>{
  const lat=Number(request.query.lat),lng=Number(request.query.lng);
  const region=await regionAt.resolve(lat,lng);
  return response.json({code:region?.code??null,name:region?.name??null});
});
// 11-20 A. 관제 대피소 주변 상황 카드(하천 수위·강수·재난문자 속 장소·근처 제보·도로 CCTV). 규칙 요약, 담당자 참고용.
const shelterRiverTrend=new RiverTrend();
app.get('/api/shelter-context',async(request,response)=>{
  try{
    const point=readCoordinates(request.query);
    const [live,alerts,community,cctv]=await Promise.all([
      liveHub.readSources(point,['weather','river']).catch(()=>null),
      officialAlerts.readAll().catch(()=>({items:[]as LiveAlertItem[]})),
      operationsStore.publicSnapshot(point).catch(()=>({hazards:[]})),
      camerasNear(point).catch(()=>({enabled:true,items:[]})),
    ]);
    const river=live?.river;
    const change=river?.ok?shelterRiverTrend.change10m(river.stationCode??river.stationName??'',river.observedAt,river.waterLevel):null;
    // 11-24 점검: 결빙·공습 문자 장소가 대피소 카드를 '위험'으로 올리지 않게, 침수 관련 문자만(규칙 또는 AI).
    const items=floodAlertsOnly(alertPlaces.attach(alerts.items.slice(0,200)));
    return response.json({ok:true,context:buildShelterContext(point,{river,rain:live?.weather,alerts:items,hazards:community.hazards as Array<{lat:number;lng:number}>,cctv,riverChange10m:change})});
  }catch(error){return response.status(400).json(safeFailure(error));}
});
app.get('/api/status', (_request, response) => {
  response.json({
    services: {
      weather: Boolean(process.env.KMA_SERVICE_KEY),
      radar: Boolean(process.env.KMA_API_HUB_AUTH_KEY),
      river: Boolean(process.env.HRFCO_SERVICE_KEY),
      kakaoMap: Boolean(process.env.VITE_KAKAO_MAP_KEY),
      kakaoMobility: Boolean(process.env.KAKAO_REST_API_KEY),
      shelter: Boolean(process.env.SAFETYDATA_SERVICE_KEY),
      traffic: Boolean(process.env.UTIC_SERVICE_KEY),
    },
  });
});
app.get('/api/health', (_request,response)=>response.json({ok:true,service:'RainPath',mode:isProduction?'production':'development'}));
// 11-23 CCTV 자동 순찰 대상: 반경 3km 국도 CCTV 중 침수 예상 구역 안 → 가까운 순 최대 6대.
app.get('/api/cctv/patrol', async (request, response) => {
  try {
    const point = readCoordinates(request.query);
    // 11-23 Codex 지적: 목록 조회 실패를 빈 목록('CCTV 없음')으로 보이지 않게 failed로 구분한다.
    const near: { enabled: boolean; items: Awaited<ReturnType<typeof camerasWithin>>['items']; failed?: boolean } = await camerasWithin(point, PATROL_POLICY.radiusKm, 30).catch(() => ({ enabled: true, items: [], failed: true }));
    if (near.failed) { response.set('Cache-Control', 'no-store'); return response.json({ ok: false, enabled: true, failed: true, items: [], message: 'CCTV 목록을 불러오지 못했습니다.' }); }
    // 11-24 사용자 지적: 3km 안 국도 CCTV가 없으면 '지금 순찰'이 꺼진 채 이유를 알 수 없었다 → 10km까지 넓혀 다시 찾는다(넓힌 반경을 함께 알려 준다).
    let radiusKm: number = PATROL_POLICY.radiusKm;
    if (near.enabled && !near.items.length) { const wide = await camerasWithin(point, PATROL_POLICY.wideRadiusKm, 30).catch(() => null); if (wide?.items.length) { near.items = wide.items; radiusKm = PATROL_POLICY.wideRadiusKm; } }
    const index = await floodZonesReady;
    const items = patrolOrder(near.items.map(c => { const z = index.loaded ? index.lookup(c.lat, c.lng) : null; return { ...c, inFloodZone: !!z?.inZone, ...(z?.inZone && z.depthLabel ? { depthLabel: z.depthLabel } : {}) }; }));
    response.set('Cache-Control', 'no-store');
    return response.json({ ok: true, enabled: near.enabled, items, policy: { radiusKm, wideRadiusKm: PATROL_POLICY.wideRadiusKm, maxCameras: PATROL_POLICY.maxCameras, intervalMinutes: PATROL_POLICY.intervalMs / 60000 } });
  } catch (error) { return response.status(400).json(safeFailure(error)); }
});
// 11-23 관제 지도용: 지금 보이는 화면 범위의 침수 예상 구역(100년 빈도)을 투명 PNG 한 장으로. 너무 넓은 범위는 204(그리지 않음).
app.get('/api/flood-zone/overlay', async (request, response) => {
  const box = parseOverlayBox(request.query as Record<string, unknown>);
  if ('error' in box) return box.error === 'too-wide' ? response.status(204).end() : response.status(400).json({ error: box.error });
  try {
    const index = await floodZonesReady;
    if (!index.grid) return response.status(204).end();
    const png = encodePng(index.grid.renderOverlay(box), box.width, box.height);
    response.set('Cache-Control', 'public, max-age=3600').type('image/png');
    return response.send(png);
  } catch (error) { return response.status(500).json(safeFailure(error)); }
});
// 11-23 이 위치가 홍수위험지도(100년 빈도) 침수 예상 구역인지. 원본 파일을 서버에서만 읽고 판정 결과만 돌려준다.
app.get('/api/flood-zone', async (request, response) => {
  try {
    const point = readCoordinates(request.query);
    const index = await floodZonesReady;
    response.set('Cache-Control', 'public, max-age=3600');
    return response.json(index.loaded ? index.lookup(point.lat, point.lng) : { ok: true, covered: false, inZone: false });
  } catch (error) { return response.status(400).json(safeFailure(error)); }
});
// 11-30 사용자 요청: 앱을 닫아도 위험 알림(안드로이드 앱 0.3.12+가 15분마다 묻는다).
// 시민 앱 신호등과 같은 규칙 = 관측 판단(강수·예보·하천·통제·침수 예상 구역) + 이 지역 관련 재난문자. 판단만 돌려주고 저장하지 않는다.
app.get('/api/risk-watch', async (request, response) => {
  const point = watchPoint(request.query.lat, request.query.lng);
  if (!point) return response.status(400).json({ ok: false, message: '좌표를 확인하세요.' });
  try {
    const now = Date.now();
    const [snapshot, flood, admin] = await Promise.all([
      getSnapshot(point),
      floodZonesReady.then(index => index.loaded ? index.lookup(point.lat, point.lng) : undefined).catch(() => undefined),
      regionAt.resolve(point.lat, point.lng).catch(() => null),
    ]);
    const risk = assessRisk({ weather: snapshot.weather ?? { ok: false }, river: snapshot.river ?? { ok: false }, traffic: snapshot.traffic ?? { ok: false }, flood: flood && (flood as { ok?: boolean }).ok ? flood as never : undefined }, now);
    const region = (admin?.code ? queryRegion(admin.code) : undefined) ?? alertRegionFor(point);
    const alerts = region ? await officialAlerts.read(region).catch(() => null) : null;
    const check = alertCheck(alerts ? alertPlaces.attach(alerts.items) : [], risk, point, region?.name, now);
    response.set('Cache-Control', 'no-store');
    return response.json({ ok: true, level: watchLevel(risk, check), observedLevel: risk.level, alert: check.state === 'triggered' ? { level: check.level, count: check.matches.length } : null, region: region?.name ?? null, alertsState: alerts?.state ?? 'none', checkedAt: new Date(now).toISOString() });
  } catch (error) { return response.status(400).json(safeFailure(error)); }
});

app.get('/api/config', (_request, response) => {
  response.json({ kakaoMapKey: process.env.VITE_KAKAO_MAP_KEY || null });
});

app.get('/api/live', async (request, response) => {
  if(process.env.LOCAL_ARCHIVE_PREVIEW==='1')return response.status(503).json({ok:false,message:'로컬 저장 표본 확인 모드입니다. 전국 조회 화면에서 저장 자료를 확인하세요.'});
  let cleanup: (() => void) | undefined;
  try {
    const coords = readCoordinates(request.query);
    if (request.query.stream !== '1') return response.json(await getSnapshot(coords));
    response.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    const subscription = liveHub.subscribe(coords, event => {
      if (!response.destroyed && !response.writableEnded) response.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => { if (!response.destroyed && !response.writableEnded) response.write(': keep-alive\n\n'); }, 8000);
    cleanup = () => { clearInterval(heartbeat); subscription.unsubscribe(); };
    response.once('close', cleanup);
    await subscription.completion;
    if (!response.destroyed && !response.writableEnded) response.end();
  } catch (error) {
    if (!response.headersSent) response.status(400).json(safeFailure(error));
    else if (!response.destroyed && !response.writableEnded) response.end();
  } finally { cleanup?.(); }
});

app.get('/api/directions', async (request, response) => {
  try {
    const origin = String(request.query.origin || '');
    const destination = String(request.query.destination || '');
    if (!/^\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(origin) || !/^\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(destination)) {
      throw new Error('출발지와 목적지 좌표가 필요합니다.');
    }
    const [ox,oy]=origin.split(',').map(Number),[dx,dy]=destination.split(',').map(Number);
    const from=readCoordinates({lat:oy,lng:ox}),to=readCoordinates({lat:dy,lng:dx});
    if(distanceMeters(from,to)>50_000) throw new Error('대피 경로는 출발지에서 50km 이내로 선택하세요.');
    const [snapshot,traffic,initial,community]=await Promise.all([liveHub.readSources(from,['weather','river','traffic']),fetchTraffic().catch(safeFailure),routeCandidates(from,to),operationsStore.publicSnapshot()]);
    const currentRisk=assessRisk({weather:snapshot.weather,river:snapshot.river,traffic:snapshot.traffic??{ok:false}});
    const severeRain=routeRainRisk(snapshot.weather) || ['경계','위험'].includes(currentRisk.level??'');
    const options={trafficOk:usableTraffic(traffic),trafficAt:traffic.ok?traffic.fetchedAt:undefined,severeRain,origin:from,destination:to};
    const allHazards=[...(traffic.ok?traffic.items??[]:[]),...community.hazards];
    let result:LiveRoute=selectRoute(initial,allHazards,options);
    const unique=[...initial];
    let inventory:UnderpassInventory|null=null,inspected=false;
    try { inventory=JSON.parse(await readFile(resolve(projectDirectory,isProduction?'dist/data/underpass-inventory.v1.json':'public/data/underpass-inventory.v1.json'),'utf8')); } catch {}
    if(result.status==='blocked') {
      const alternatives=await routeCandidates(from,to,'TIME').catch(()=>[]);
      for(const alt of alternatives) if(!unique.some(c=>JSON.stringify(c.path)===JSON.stringify(alt.path))) unique.push(alt);
      result=selectRoute(unique,allHazards,options);
    }
    // 12-03 회피 경로: 대안 경로까지 모두 막히면 위험 지점 옆 경유지로 최대 3번 다시 받는다.
    if(result.status==='blocked') {
      const blocked=result.candidates.filter(c=>c.status==='blocked');
      const blockers=[...routeBlockers(blocked.flatMap(c=>c.hazardIds),allHazards),...underpassBlockers(blocked,severeRain)];
      let n=0;
      // 12-09 전북대 실측: 3번 안에 못 찾는 경우가 있어 자동차는 막힌 도로 방향 후보까지 최대 5번 본다.
      const found=await findDetour({origin:from,destination:to,blockers,maxTries:5,paths:blocked.map(c=>c.path),
        fetch:via=>routeCandidates(from,to,'RECOMMEND',via,`DETOUR${++n}`),
        // 12-07 Codex 점검: 공식 지하차도 목록 대조 전에 첫 후보에서 멈춰, 대조에서 보류되면 남은 후보를 보지 않았다 → 대조까지 한 결과로 판정.
        check:extra=>inspectRouteInventory(selectRoute([...unique,...extra],allHazards,options),inventory,severeRain),
        // 우회로가 대조에서 '보류'만 나와도 받아서 '보류' 안내를 한다('모든 후보가 위험구간과 겹침'이라고 잘못 말하지 않게). 통과(candidate)를 찾을 때까지 더 본다.
        passes:r=>r.candidates.some(c=>c.id.startsWith('DETOUR')&&c.path.length>1&&(c.status==='candidate'||c.status==='unverified')),
        score:r=>r.status==='candidate'?0:1}).catch(()=>null);
      if(found) {
        inspected=true;
        const fastestBlocked=Math.min(...blocked.map(c=>c.durationMinutes).filter(Number.isFinite));
        result={...found.check,detour:{via:found.via,avoided:[...new Set(blockers.map(b=>b.label))].slice(0,3),extraMinutes:found.check.status==='candidate'&&Number.isFinite(fastestBlocked)?Math.max(0,found.check.durationMinutes-fastestBlocked):undefined}};
      }
    }
    if(!usableRain(snapshot.weather)) {
      result.limitations.unshift('강수자료가 없어 지하차도 위험 판단이 제한됩니다.');
      if(result.status==='candidate') result={...result,status:'unverified',safetyGrade:'안내 보류',selectedId:undefined,path:[],distanceKm:0,durationMinutes:0,avoidedHazards:0,message:'강수자료가 없어 경로 검증을 보류합니다.'};
    }
    if(!inspected) result=inspectRouteInventory(result,inventory,severeRain); // 우회 결과는 이미 대조함
    const shelterId=typeof request.query.shelterId==='string'?request.query.shelterId:undefined;
    result=applyFacilityRouteGate(result,community.facilities.find(f=>f.shelterId===shelterId),to);
    response.json({...result,destination:to,operationsRevision:community.revision});
  } catch (error) {
    response.status(400).json(safeFailure(error));
  }
});

// 11-23 도보 경로 위험 검사: TMAP 보행자 경로 × (UTIC 통제·확인 제보 + 침수 예상 구역 + 지하보도·계단·교량).
app.get('/api/walk-route', async (request, response) => {
  try {
    const parse = (v: unknown) => { const s = String(v || ''); if (!/^\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(s)) throw new Error('출발지와 목적지 좌표가 필요합니다.'); const [lng, lat] = s.split(',').map(Number); return readCoordinates({ lat, lng }); };
    const from = parse(request.query.origin), to = parse(request.query.destination);
    if (distanceMeters(from, to) > WALK_POLICY.maxKm * 1000) throw new Error(`도보 검사는 ${WALK_POLICY.maxKm}km 이내만 합니다.`);
    if (!process.env.TMAP_APP_KEY) return response.json({ ok: false, enabled: false, message: '도보 경로 검사가 아직 연결되지 않았습니다.' });
    // 12-07 휠체어·유모차: stairs=avoid면 TMAP '계단 제외' 경로로 받는다.
    const stairFree = request.query.stairs === 'avoid';
    const [route, snapshot, traffic, community, index] = await Promise.all([fetchWalkRoute(from, to, Date.now(), [], stairFree),liveHub.readSources(from, ['weather', 'river', 'traffic']), fetchTraffic().catch(safeFailure), operationsStore.publicSnapshot(), floodZonesReady]);
    const currentRisk = assessRisk({ weather: snapshot.weather, river: snapshot.river, traffic: snapshot.traffic ?? { ok: false } });
    const severeRain = routeRainRisk(snapshot.weather) || ['경계', '위험'].includes(currentRisk.level ?? '');
    const hazards = activeHazards([...(traffic.ok ? traffic.items ?? [] : []), ...community.hazards]);
    const ctx = { hazards, severeRain, hazardsFresh: usableTraffic(traffic), rainKnown: usableRain(snapshot.weather), flood: index.loaded ? (lat: number, lng: number) => index.lookup(lat, lng) : undefined, stairFree };
    const check = checkWalkRoute(route, ctx);
    const tag = stairFree ? '(계단 제외)' : '';
    // 12-03 회피 경로: 막힌 경로는 위험 지점 옆 경유지로 최대 3번 다시 받아 같은 검사를 한다.
    if (check.status === 'blocked') {
      const found = await findDetour({ origin: from, destination: to, blockers: walkBlockers(check), fetch: via => fetchWalkRoute(from, to, Date.now(), via, stairFree), check: r => checkWalkRoute(r, ctx), passes: c => c.status !== 'blocked', score: c => walkScore({ ...c, stairFree }) }).catch(() => null);
      if (found) return response.json({ ok: true, enabled: true, source: `TMAP 보행자 길찾기${tag}(경유지 우회) · UTIC · 홍수위험지도`, checkedAt: new Date().toISOString(), severeRain, stairFree, ...found.check, detour: walkDetourInfo(check, found) });
    }
    return response.json({ ok: true, enabled: true, source: `TMAP 보행자 길찾기${tag} · UTIC · 홍수위험지도`, checkedAt: new Date().toISOString(), severeRain, stairFree, ...check });
  } catch (error) { return response.status(400).json(safeFailure(error)); }
});

app.use('/api', (_request,response) => response.status(404).json({ok:false,message:'지원하지 않는 API입니다.'}));
app.use((error:unknown,_request:express.Request,response:express.Response,next:express.NextFunction)=>{
  if(response.headersSent)return next(error);
  response.status((error as any)?.type==='entity.too.large'?413:400).json({ok:false,message:'요청 본문 형식·크기를 확인하세요.'});
});
if (isProduction) {
  app.use(express.static(resolve(projectDirectory, 'dist'),{setHeaders(response,path){
    // Only content-hashed build assets are immutable. HTML and worker metadata
    // must revalidate so a deployment cannot strand clients on removed chunks.
    if(/[\\/]assets[\\/].*-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(path))response.setHeader('Cache-Control','public, max-age=31536000, immutable');
    else if(/(?:index\.html|sw\.js|manifest\.webmanifest)$/.test(path))response.setHeader('Cache-Control','no-cache');
  }}));
  app.use(['/assets','/data'],(_request,response)=>response.status(404).type('text').send('자료 파일을 찾을 수 없습니다.'));
  app.get('*', (_request, response) => response.set('Cache-Control','no-cache').sendFile(resolve(projectDirectory, 'dist', 'index.html')));
} else {
  const vite = await createViteServer({
    root: projectDirectory,
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

app.listen(port, process.env.LOCAL_ONLY==='1'?'127.0.0.1':'0.0.0.0', () => {
  console.log(`RainPath server ready at http://localhost:${port}`);
  // 11-23 배포·재시작 직후 첫 조회가 36초 걸렸다(대피시설 명단·관측소 목록 등 캐시가 비어 있음).
  // 기본 시연 위치(거제 고현)를 한 번 미리 불러 둔다. 실패해도 서비스에는 영향 없음.
  if (isProduction && process.env.WARMUP !== '0') setTimeout(() => {
    const started = Date.now();
    void getSnapshot({ lat: 34.8806, lng: 128.6211 }).then(() => console.log(`Warm-up done in ${Date.now() - started}ms`)).catch(() => console.warn('Warm-up failed; first request will fill caches.'));
    // 전국 강수·특보(기상청 API허브)도 첫 조회가 길다(11-23 60초) → 함께 미리 받는다.
    void Promise.all([nationalLiveFeed.readRain(), nationalLiveFeed.readWarnings()]).then(() => console.log(`National warm-up done in ${Date.now() - started}ms`)).catch(() => {});
  }, 1500).unref();
});
