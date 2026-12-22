import type { LiveRiver } from '../types';
import { distanceMeters } from '../domain/routing';
import { RISK_POLICY } from '../domain/risk';
import { riverCoordinate, riverNumber, riverObservationTime, verifyBasin, verifyThresholds, type RiverPoint, type BasinEvidence } from '../domain/riverVerification';
import { standardWatershedMatch, sameStandardWatershed, STANDARD_WATERSHED_POLICY } from './standardWatersheds';

type Row = Record<string, unknown>;
type Reader = (url: URL, options?: RequestInit, timeoutMs?: number) => Promise<any>;
type BasinReviewNote = {stationCode:string; sourceUrl:string; basinId:string; geometryRole:'standard-watershed'; reason:string};
export const PUBLIC_RIVER_ORIGIN = 'https://www.nakdongriver.go.kr';
export const RIVER_POLICY = { primaryTimeoutMs: 5000, fallbackTimeoutMs: 12000, circuitMs: 300000, cacheMs: 120000, publicationLagMs: 20*60000, publishingHoldMs: 20*60000 };
export const kstRiverSlot = (now: number) => new Date(Math.floor(now/600000)*600000 + 9*3600000).toISOString().slice(0,16).replace(/\D/g,'');
export function isRiverTransportFailure(error: unknown): boolean {
  const e = error as { name?: string; cause?: { code?: string } };
  return ['TimeoutError','AbortError'].includes(e?.name ?? '') ||
    ['UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ECONNRESET','EAI_AGAIN','ENOTFOUND'].includes(e?.cause?.code ?? '');
}
function rows(value: any): Row[] {
  if (!Array.isArray(value) || !value.length || value.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error('수위 제공기관 응답 형식을 확인할 수 없습니다.');
  return value;
}
function stationPoint(row: Row): RiverPoint | null {
  const lat = riverCoordinate(row.lat), lng = riverCoordinate(row.lon);
  return lat !== null && lng !== null && lat >= 32 && lat <= 39 && lng >= 124 && lng <= 132 ? { lat, lng } : null;
}
export function nearestRiverStation(stations: Row[], location: RiverPoint, observedCodes?: Set<string>) {
  const choices = stations.map(row => ({ row, coordinates: stationPoint(row) }))
    .filter(item => item.coordinates && /^\d{7}$/.test(String(item.row.wlobscd)) && (!observedCodes || observedCodes.has(String(item.row.wlobscd))))
    .map(item => ({ row: item.row, coordinates: item.coordinates!, distanceKm: distanceMeters(location,item.coordinates!)/1000 }))
    .filter(item => item.distanceKm <= RISK_POLICY.maxRiverDistanceKm)
    .sort((a,b) => a.distanceKm-b.distanceKm);
  if (!choices.length) throw new Error('10km 이내의 연결 가능한 수위 관측소를 확인하지 못했습니다.');
  // 11-23 전국 표준유역이 있으면: 5km 안에서 '같은 표준유역 + 기준수위 있는' 관측소를 가장 가까운 것보다 먼저 고른다.
  // 예) 포항 인덕동: 가장 가까운 형산교(3.5km)는 다른 유역, 같은 냉천 유역의 문덕3교(4.3km)를 쓴다.
  const hasThreshold = (row: Row) => ['wrnwl', 'almwl', 'srswl'].some(k => riverNumber(row[k]) !== null && riverNumber(row[k])! > 0);
  const sameBasin = choices.find(c => c.distanceKm <= STANDARD_WATERSHED_POLICY.maxDistanceKm && hasThreshold(c.row) && sameStandardWatershed(location, c.coordinates));
  return sameBasin ?? choices[0];
}
export function latestPublicMeasurement(payload: any, stationCode: string, start: string, end: string): Row {
  if (String(payload?.info?.wlobscd) !== stationCode || String(payload.info.sdt) !== start || String(payload.info.edt) !== end) throw new Error('수위 관측소 또는 조회 시간 범위가 응답과 일치하지 않습니다.');
  const table = rows(payload.table);
  if (table.some(row => String(row.wlobscd) !== stationCode || !riverObservationTime(row.ymdhm) || String(row.ymdhm) < start || String(row.ymdhm) > end)) throw new Error('수위 관측 시각 또는 관측소가 올바르지 않습니다.');
  const times = table.map(row => String(row.ymdhm));
  if (new Set(times).size !== times.length) throw new Error('동일 수위 시각이 중복되어 자료 확인을 보류합니다.');
  const latest = [...table].sort((a,b) => String(b.ymdhm).localeCompare(String(a.ymdhm)))[0];
  // Never carry forward a previous value or substitute EL.m/wl10 when the newest slot is missing.
  if (latest.wldpyn !== 'Y' || String(latest.wloffchk) !== '0' || riverNumber(latest.wl) === null) throw new Error('최신 수위가 결측·미공개·점검 상태입니다. 이전 수위로 대체하지 않습니다.');
  return latest;
}
// The map-list SRSWL is not always the value plotted in the official station
// chart. Use the chart's actual reference series, never PFH or zero-valued info
// defaults, and only for the identical station, time window and water sample.
export function publicChartThresholds(payload: any, stationCode: string, start: string, end: string, measurement: Row): Row {
  if (String(payload?.info?.wlobscd) !== stationCode || String(payload.info.sdt) !== start || String(payload.info.edt) !== end) throw new Error('기준수위 그래프의 관측소·시간 범위가 일치하지 않습니다.');
  const first = Date.parse(riverObservationTime(start) ?? ''), last = Date.parse(riverObservationTime(end) ?? '');
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last || last-first > 2*3600000) throw new Error('기준수위 그래프 조회 기간이 올바르지 않습니다.');
  const slots: string[] = [];
  for (let time=first;time<=last;time+=600000) {
    const kst = new Date(time+9*3600000).toISOString();
    slots.push(`${kst.slice(8,10)} ${kst.slice(11,16)}`);
  }
  const chart = payload.chart;
  if (!chart || !Array.isArray(chart.timeList) || JSON.stringify(chart.timeList) !== JSON.stringify(slots)) throw new Error('기준수위 그래프 시각 배열이 원본 조회 범위와 다릅니다.');
  const at = String(measurement.ymdhm);
  const water = riverNumber(measurement.wl);
  const index = slots.indexOf(`${at.slice(6,8)} ${at.slice(8,10)}:${at.slice(10,12)}`);
  if (String(measurement.wlobscd) !== stationCode || water === null || !riverObservationTime(at) || at < start || at > end || index < 0 || !Array.isArray(chart.wlList) || chart.wlList.length !== slots.length ||
      riverNumber(chart.wlList[index]) === null || Math.abs(riverNumber(chart.wlList[index])! - water) > 0.005) throw new Error('기준수위 그래프와 수위 표의 동일 시각 관측값이 일치하지 않습니다.');
  const reference = (key: string, required: boolean): number | null => {
    const values = chart[key];
    if (!Array.isArray(values) || values.length !== slots.length) throw new Error('기준수위 그래프 참조선이 누락되었습니다.');
    const numbers = values.map(riverNumber);
    if (numbers.some((value: number|null) => value === null || value <= 0 || value > 100) || new Set(numbers).size !== 1) {
      if (!required) return null;
      throw new Error('기준수위 그래프 참조선이 결측·변동·비정상 상태입니다.');
    }
    return numbers[0];
  };
  const thresholds = {attwl:reference('attList',true),wrnwl:reference('wrnList',true),almwl:reference('almList',true),srswl:reference('srsList',true)};
  if (verifyThresholds(thresholds,riverNumber(measurement.wl)!).thresholdValidation !== 'verified') throw new Error('기준수위 그래프 참조선의 단계 순서가 일치하지 않습니다.');
  return thresholds;
}
export class RiverProvider {
  private cache = new Map<string, { until: number; value: any; receivedAt: string }>();
  private pending = new Map<string, Promise<any>>();
  private primaryRetryAt = 0;
  constructor(private read: Reader, private key: () => string, private basins: BasinEvidence[] = [], private clock = Date.now, private basinReviews: BasinReviewNote[] = []) {}
  private async memo(name: string, task: () => Promise<any>, ttl = RIVER_POLICY.cacheMs) {
    const cached = this.cache.get(name);
    if (cached && cached.until > this.clock()) return cached.value;
    if (this.pending.has(name)) return this.pending.get(name);
    const operation = task(); this.pending.set(name,operation);
    try {
      const value = await operation;
      if (this.cache.size >= 500) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(name,{ value, until: this.clock()+ttl, receivedAt:new Date(this.clock()).toISOString() }); return value;
    } finally { this.pending.delete(name); }
  }
  private result(station: ReturnType<typeof nearestRiverStation>, measurement: Row, transport: NonNullable<LiveRiver['transport']>, location: RiverPoint, rawThresholds = station.row, thresholdEvidence?: LiveRiver['thresholdEvidence']): Omit<LiveRiver,'ok'> {
    const waterLevel = riverNumber(measurement.wl), observedAt = riverObservationTime(measurement.ymdhm);
    if (waterLevel === null || waterLevel < -30 || waterLevel > 100 || !observedAt || Date.parse(observedAt) > this.clock()) throw new Error('수위 값·단위 또는 관측 시각이 유효하지 않습니다.');
    const riverName = String(station.row.rvnm ?? '').trim() || undefined;
    const stationCode = String(station.row.wlobscd);
    const threshold = verifyThresholds(rawThresholds, waterLevel);
    let basinVerification = verifyBasin(location,{ stationCode, riverName, coordinates: station.coordinates },this.basins,this.clock());
    const review = this.basinReviews.find(note=>note.stationCode === stationCode);
    if (basinVerification.status === 'unverified' && review) basinVerification = {...basinVerification,reason:review.reason,sourceUrl:review.sourceUrl,basinId:review.basinId};
    const nameForDisplay = riverName ?? (basinVerification.status === 'matched'
      ? this.basins.find(rule => rule.stationCode === stationCode && rule.basinId === basinVerification.basinId && rule.sourceUrl === basinVerification.sourceUrl)?.riverName : undefined);
    return { source: transport === 'standard-api' ? '홍수통제소 표준수문DB' : '낙동강홍수통제소 공개 수문자료 · 대체 수신',
      transport, sourceUrl: transport === 'standard-api' ? 'https://www.hrfco.go.kr/web/openapiPage/reference.do' : PUBLIC_RIVER_ORIGIN+'/sumun/wlList.do',
      stationCode, stationName: String(station.row.obsnm ?? stationCode), address: String(station.row.addr ?? ''), riverName: nameForDisplay,
      coordinates: station.coordinates, distanceKm: Number(station.distanceKm.toFixed(1)), observedAt, waterLevel,
      fetchedAt: new Date(this.clock()).toISOString(), ...threshold, warningLevel: threshold.thresholds.warning,
      thresholdEvidence: thresholdEvidence ?? {source:'standard-api-metadata',sourceUrl:'https://www.hrfco.go.kr/web/openapiPage/reference.do',fetchedAt:this.cache.get('standard-stations')?.receivedAt??new Date(this.clock()).toISOString(),reason:'동일 관측소의 표준 API 원본 WRNWL·ALMWL·SRSWL을 사용합니다.'},
      basinMatched: basinVerification.status === 'matched', basinVerification, measurementQuality: 'raw-realtime',
      ...(() => { const ws = basinVerification.status === 'matched' ? undefined : standardWatershedMatch(location, { stationCode, coordinates: station.coordinates, distanceKm: station.distanceKm }); return ws ? { standardWatershed: ws } : {}; })(),
      ...(transport === 'nakdong-public' ? { fallbackReason: '표준 API 네트워크 연결 실패. 공개 수문자료의 원본 관측 시각·수위로 대체 수신했습니다.' } : {}) };
  }
  private async standard(location: RiverPoint, key: string) {
    const metadata: Row[] = await this.memo('standard-stations',async()=>rows((await this.read(new URL(`https://api.hrfco.go.kr/${encodeURIComponent(key)}/waterlevel/info.json`),undefined,RIVER_POLICY.primaryTimeoutMs)).content),6*3600000);
    const observations: Row[] = await this.memo('standard-observations',async()=>rows((await this.read(new URL(`https://api.hrfco.go.kr/${encodeURIComponent(key)}/waterlevel/list/10M.json`),undefined,RIVER_POLICY.primaryTimeoutMs)).content));
    const codes = new Set(observations.map(row => String(row.wlobscd)));
    const station = nearestRiverStation(metadata,location,codes);
    const matches = observations.filter(row => String(row.wlobscd) === String(station.row.wlobscd));
    if (matches.length !== 1) throw new Error('수위 관측소 자료가 중복되어 확인을 보류합니다.');
    return this.result(station,this.heldIfPublishing(matches[0]),'standard-api',location);
  }
  // 12-14: 새 10분 자료가 올라오는 첫 1~2분은 일부 관측소 wl이 '-'로 온다(거제·전주에서 10분마다 약 2분 미수신).
  // 그때만 같은 관측소의 직전 유효값을 원래 관측 시각 그대로 쓴다. 20분이 지나면 쓰지 않는다(관측소 고장은 그대로 미수신).
  private lastValid = new Map<string, Row>();
  private heldIfPublishing(row: Row): Row {
    const code = String(row.wlobscd), at = riverObservationTime(row.ymdhm), wl = riverNumber(row.wl);
    if (wl !== null && at) {
      if (this.lastValid.size >= 5000 && !this.lastValid.has(code)) this.lastValid.clear();
      this.lastValid.set(code, row);
      return row;
    }
    const held = this.lastValid.get(code), heldAt = held ? riverObservationTime(held.ymdhm) : null;
    if (held && heldAt && this.clock() - Date.parse(heldAt) <= RIVER_POLICY.publishingHoldMs) return held;
    return row;
  }
  private async publicSource(location: RiverPoint) {
    const end = kstRiverSlot(this.clock()-RIVER_POLICY.publicationLagMs), start = kstRiverSlot(this.clock()-80*60000);
    const post = (path: string, body: Record<string,string>) => this.read(new URL(PUBLIC_RIVER_ORIGIN+path),{
      method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded',Referer:PUBLIC_RIVER_ORIGIN+'/sumun/wlList.do'},
      body:new URLSearchParams(body).toString(),
    },RIVER_POLICY.fallbackTimeoutMs);
    const metadata = await this.memo('public-stations',async()=>rows(await post('/sumun/servlet/rthdlatLonList.do',{check:'wl',ymdhm:end})));
    const station = nearestRiverStation(metadata,location);
    const code = String(station.row.wlobscd);
    const [payload, chart] = await Promise.all([
      this.memo('public-series:'+code+':'+end,()=>post('/servlet/wlPopupData.do',{wlobscd:code,sdt:start,edt:end,type:'10M'})),
      this.memo('public-chart:'+code+':'+end,()=>post('/servlet/wlPopupChart.do',{wlobscd:code,sdt:start,edt:end,type:'10M'})).catch(()=>null),
    ]);
    const measurement = latestPublicMeasurement(payload,code,start,end);
    const originalMapThresholds = verifyThresholds(station.row,riverNumber(measurement.wl)!).thresholds;
    let thresholds: Row;
    let thresholdEvidence: NonNullable<LiveRiver['thresholdEvidence']>;
    try {
      thresholds = publicChartThresholds(chart,code,start,end,measurement);
      const effective = verifyThresholds(thresholds,riverNumber(measurement.wl)!).thresholds;
      const changed = (Object.keys(effective) as (keyof typeof effective)[]).some(field=>originalMapThresholds[field] !== effective[field]);
      thresholdEvidence = {source:'nakdong-public-chart',sourceUrl:PUBLIC_RIVER_ORIGIN+`/sumun/popup/wlPopup.do?Fbscd=${encodeURIComponent(String(station.row.fbscd ?? ''))}&Obscd=${code}`,
        fetchedAt:this.cache.get('public-chart:'+code+':'+end)?.receivedAt??new Date(this.clock()).toISOString(),originalMapThresholds,
        reason:changed ? '공식 지도 목록과 상세 그래프의 기준값이 다릅니다. 동일 관측소·시각·수위 표와 대조한 상세 그래프 참조선을 사용합니다. 계획홍수위(PFH)를 심각수위로 복사하지 않습니다.' : '동일 관측소·시각·수위 표와 일치하는 공식 상세 그래프 참조선을 확인했습니다.'};
    } catch {
      // Without verified graph references, preserve observation delivery but do
      // not promote possibly corrupted map fields to valid scoring thresholds.
      thresholds = {attwl:null,wrnwl:null,almwl:null,srswl:null};
      thresholdEvidence = {source:'nakdong-public-map',sourceUrl:PUBLIC_RIVER_ORIGIN+'/sumun/wlList.do',fetchedAt:new Date(this.clock()).toISOString(),originalMapThresholds,
        reason:'공식 상세 그래프의 기준수위를 검증하지 못했습니다. 지도 목록만으로 기준수위를 확정하지 않으며 위험점수에서 제외합니다.'};
    }
    return this.result(station,measurement,'nakdong-public',location,thresholds,thresholdEvidence);
  }
  async fetch(location: RiverPoint): Promise<Omit<LiveRiver,'ok'>> {
    const key = this.key();
    if (this.clock() >= this.primaryRetryAt) {
      try { return await this.standard(location,key); }
      catch (error) {
        if (!isRiverTransportFailure(error)) throw error;
        this.primaryRetryAt = this.clock()+RIVER_POLICY.circuitMs;
      }
    }
    return this.publicSource(location);
  }
}
