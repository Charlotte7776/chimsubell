import {mediaMetadata} from '../domain/reportMedia';
import {OperationInputError,OperationUnavailableError} from './operationErrors';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { buildConfirmedZone, CONFIRMED_ZONE_HOURS, CONFIRMED_ZONE_NAME } from '../domain/confirmedZones';
import type { RiskZone } from '../types';
import { canRaise, isActiveOverride, LEVEL_OVERRIDE_HOURS, OVERRIDE_DURATION, validDuration,LEVEL_OVERRIDE_RADIUS_M, levelRank, overridePlaceKey, RAISE_LEVELS, type LevelOverrideRecord, type PublicLevelOverride } from '../domain/levelOverride';
import { isDeepStrictEqual } from 'node:util';
import { OPERATIONS_POLICY, reportHazard, reportStatus, type CitizenReport, type CommunitySnapshot, type ControlEvidence, type FacilityCheck } from '../domain/operations';
import { distanceMeters, hazardFootprint, validPoint } from '../domain/routing';
import { ownsReceipt, receiptHash, receiptNotFound, receiptView, ReportReceiptError, requestCredentials } from './reportReceipts';

// 11-20 zones: 관제가 확인한 제보 묶음("확인된 위험 구간"). 예전 파일에는 없으므로 없으면 빈 목록으로 읽는다.
export type ConfirmedZoneRecord = { id: string; confirmedAt: string; zone: RiskZone };
// 12-07 overrides: 담당자 단계 올리기. 예전 파일에는 없으므로 없으면 빈 목록으로 읽는다.
type State = { version: 1; revision: number; reports: CitizenReport[]; facilities: FacilityCheck[]; controls: ControlEvidence[]; zones: ConfirmedZoneRecord[]; overrides: LevelOverrideRecord[] };
const text = (v: unknown, min: number, max: number) => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max || /[<>\u0000-\u001f]/.test(v)) throw new OperationInputError('문자 길이·형식을 확인하세요.');
  return v.trim();
};
const noContact = (value: string) => {
  if (/https?:\/\/|www\.|[\w.+-]+@[\w.-]+|(?:\+?82[- .]?)?0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}/i.test(value)) throw new OperationInputError('제보에는 연락처·이메일·URL·개인정보를 넣지 마세요.');
  return value;
};
function timestamp(value: unknown) {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new OperationInputError('시간대가 있는 올바른 시각이 필요합니다.');
  return new Date(value).toISOString();
}
function period(start: string, end: string, now: number, maxHours: number) {
  if (Date.parse(start) > now || Date.parse(end) <= now || Date.parse(end) <= Date.parse(start) || Date.parse(end) - Date.parse(start) > maxHours * 3600000) throw new OperationInputError('확인시각·유효기간을 확인하세요.');
}
function reportFields(body: any) {
  if (!body || body.consent !== true || !['침수','통제','지하차도'].includes(body.type) || !validPoint(body) || typeof body.lat !== 'number' || typeof body.lng !== 'number') throw new OperationInputError('제보 종류·위치·위치 저장 동의를 확인하세요.');
  let attachments;try{attachments=body.attachments===undefined?[]:mediaMetadata(body.attachments);}catch(e){throw new OperationInputError((e as Error).message);}
  const observedAt = timestamp(body.observedAt);
  return { type: body.type as CitizenReport['type'], lat: body.lat, lng: body.lng, observedAt, description: noContact(text(body.description, 5, 500)), ...(attachments.length?{attachments}:{}) };
}
export function validateReport(body: any, now = Date.now()) {
  const input = reportFields(body);
  if (Date.parse(input.observedAt) > now || now - Date.parse(input.observedAt) > OPERATIONS_POLICY.reportHours * 3600000) throw new Error('2시간 이내 직접 확인한 상황만 제보하세요.');
  return input;
}
export function validateFacilityCheck(body: any, now = Date.now()): FacilityCheck {
  if (!body || !['open','closed','unknown'].includes(body.operation) || !['accessible','blocked','unknown'].includes(body.access) || !(body.remainingPlaces === null || Number.isSafeInteger(body.remainingPlaces) && body.remainingPlaces >= 0 && body.remainingPlaces <= 100000) || body.entrance !== undefined && !validPoint(body.entrance)) throw new OperationInputError('시설 상태·남은 자리·출입구를 확인하세요.');
  if (body.operation === 'closed' && body.remainingPlaces !== null) throw new OperationInputError('폐쇄 시설에는 남은 자리를 표시하지 않습니다.');
  if (body.crowding !== undefined && (body.crowding !== 'busy' || body.operation !== 'open')) throw new OperationInputError('혼잡 표시는 개방 시설에만 씁니다.');
  // 11-19 '침수됨': 진입 차단으로 기록(추천 제외). 관제 입력 또는 재난문자 '침수 보고'.
  if (body.flooded !== undefined && (body.flooded !== true || body.access !== 'blocked')) throw new OperationInputError('침수 표시는 진입 차단 시설에만 씁니다.');
  const checkedAt = timestamp(body.checkedAt), expiresAt = timestamp(body.expiresAt); period(checkedAt, expiresAt, now, 24);
  return { shelterId: text(body.shelterId, 1, 100), operation: body.operation, access: body.access, remainingPlaces: body.remainingPlaces, checkedAt, expiresAt, ...(body.crowding === 'busy' ? { crowding: 'busy' as const } : {}), ...(body.flooded === true ? { flooded: true as const } : {}),
    source: noContact(text(body.source, 5, 250)), ...(body.entrance ? { entrance: {lat:body.entrance.lat,lng:body.entrance.lng} } : {}) };
}
export function validateControl(body: any, now = Date.now()): ControlEvidence {
  if (!body || body.synthetic !== false || body.historical !== false || !['침수','통제'].includes(body.zone?.type) || !['line','polygon'].includes(body.zone?.geometryKind) || !body.zone.footprint) throw new OperationInputError('현재 유효 실자료의 공식 침수 면·통제 선 원본 도형이 필요합니다.');
  try{hazardFootprint(body.zone);}catch{throw new OperationInputError('원본 도형의 좌표·형식을 확인하세요.');}
  if(body.zone.geometryKind==='line'&&!['LineString','MultiLineString'].includes(body.zone.footprint.type)||body.zone.geometryKind==='polygon'&&!['Polygon','MultiPolygon'].includes(body.zone.footprint.type))throw new OperationInputError('도형 분류와 원본 GeoJSON 유형이 일치해야 합니다.');
  let sourceUrl:URL;try{sourceUrl=new URL(body.sourceUrl);}catch{throw new OperationInputError('공식 기관 출처 URL 형식을 확인하세요.');}
  if (sourceUrl.protocol !== 'https:' || !sourceUrl.hostname.endsWith('.go.kr') || sourceUrl.username || sourceUrl.password || sourceUrl.search || sourceUrl.hash) throw new OperationInputError('키·쿼리 없는 공식 기관 HTTPS 출처가 필요합니다. 문서번호는 설명에 적으세요.');
  const availableAt = timestamp(body.availableAt), validFrom = timestamp(body.validFrom), validUntil = timestamp(body.validUntil);
  period(validFrom, validUntil, now, 24);
  if (Date.parse(availableAt) > now) throw new OperationInputError('아직 수신하지 않은 자료를 현재 경로에 사용할 수 없습니다.');
  const id = text(body.id, 1, 100), name = noContact(text(body.zone.name, 2, 100));
  return { id, availableAt, validFrom, validUntil, sourceUrl: sourceUrl.href, license: text(body.license, 2, 200), reviewedAt: new Date(now).toISOString(),
    zone: { id: 'official:' + id, type: body.zone.type, name, lat: body.zone.lat, lng: body.zone.lng, geometryKind: body.zone.geometryKind,
      footprint: body.zone.footprint, radius: 0, approximate: false, severity: 'blocked', description: '기관 도형 · 운영자 출처 검토 · ' + sourceUrl.hostname,
      source: sourceUrl.href, observedAt: validFrom, expiresAt: validUntil } };
}
// 11-20 관제 묶음 확인 → 시민 지도 "확인된 위험 구간". 원문·연락처 없이 장소 이름·건수·위치만 공개한다.
export function validateConfirmedZone(body: any, now = Date.now()): ConfirmedZoneRecord {
  if (!body || typeof body.clusterKey !== 'string' || body.clusterKey.length < 1 || body.clusterKey.length > 300 || !validPoint(body) || typeof body.lat !== 'number' || typeof body.lng !== 'number' ||
    !Number.isSafeInteger(body.radius) || body.radius < 50 || body.radius > 2000 || !['침수','통제','지하차도'].includes(body.type) ||
    !Number.isSafeInteger(body.reports) || body.reports < 0 || body.reports > 500) throw new OperationInputError('묶음 위치·반경·종류·건수를 확인하세요.');
  const lastAt = timestamp(body.lastAt);
  if (Date.parse(lastAt) > now + OPERATIONS_POLICY.deliveryClockSkewMs || now - Date.parse(lastAt) > 6 * 3600000) throw new OperationInputError('최근 6시간 안의 묶음만 확인할 수 있습니다.');
  const place = noContact(text(body.place, 2, 24));
  const id = 'confirmed:' + createHash('sha256').update(body.clusterKey).digest('hex').slice(0, 24);
  return { id, confirmedAt: new Date(now).toISOString(), zone: buildConfirmedZone(id, { lat: body.lat, lng: body.lng, radius: body.radius, type: body.type, place, reports: body.reports, lastAt }, now, false) };
}
// 12-07 담당자 단계 올리기. 같은 자리(약 100m)에서 다시 확인하면 3시간을 새로 세고 기록에 이어 적는다.
const OVERRIDE_ID = /^override:[a-f0-9]{24}$/;
const overrideId = (lat: number, lng: number) => 'override:' + createHash('sha256').update(overridePlaceKey(lat, lng)).digest('hex').slice(0, 24);
function validateOverrideBody(body: any) {
  if (!body || typeof body !== 'object' || !validPoint(body)) throw new OperationInputError('위치를 확인하세요.');
  const ruleLevel = typeof body.ruleLevel === 'string' && body.ruleLevel.length <= 10 ? body.ruleLevel : '판단 보류';
  if (!canRaise(ruleLevel, body.level)) throw new OperationInputError('규칙 단계보다 높은 단계로만 올릴 수 있습니다.');
  const aiLevel = typeof body.aiLevel === 'string' && levelRank(body.aiLevel) >= 0 ? body.aiLevel : undefined;
  const durationMin = body.durationMin === undefined ? OVERRIDE_DURATION.defaultMin : body.durationMin;
  if (!validDuration(durationMin)) throw new OperationInputError('유지 시간은 30분~24시간(분 단위)으로 정하세요.');
  return { lat: body.lat as number, lng: body.lng as number, level: body.level as LevelOverrideRecord['level'], ruleLevel, aiLevel, durationMin,
    region: noContact(text(body.region ?? '조회 지역', 2, 40)), actor: noContact(text(body.actor, 2, 20)), reason: noContact(text(body.reason, 2, 60)) };
}
function validatePersistedOverride(o: LevelOverrideRecord) {
  const at = Date.parse(timestamp(o?.confirmedAt));
  if (!o || !OVERRIDE_ID.test(o.id) || o.id !== overrideId(o.lat, o.lng) || !validPoint(o) || o.radius !== LEVEL_OVERRIDE_RADIUS_M ||
    !(RAISE_LEVELS as readonly string[]).includes(o.level) || (o.durationMin !== undefined && !validDuration(o.durationMin)) ||
    Date.parse(timestamp(o.expiresAt)) !== at + (o.durationMin ?? LEVEL_OVERRIDE_HOURS * 60) * 60000 ||
    (o.releasedAt !== undefined && Date.parse(timestamp(o.releasedAt)) < at) || !Array.isArray(o.history) || o.history.length < 1 || o.history.length > 60) throw new Error('invalid-level-override');
  text(o.actor, 2, 20); text(o.reason, 2, 60);
}
function validatePersistedZone(record: ConfirmedZoneRecord) {
  const z = record?.zone, at = Date.parse(timestamp(record?.confirmedAt));
  if (!z || typeof record.id !== 'string' || !/^confirmed:[a-f0-9]{24}$/.test(record.id) || z.id !== record.id || z.name !== CONFIRMED_ZONE_NAME || !validPoint(z) ||
    Date.parse(timestamp(z.expiresAt)) !== at + CONFIRMED_ZONE_HOURS * 3600000) throw new Error('invalid-confirmed-zone');
  noContact(text(z.description, 2, 60));
}
// Persisted files can be restored or partially damaged independently of HTTP
// validation. Recheck their evidence at the original acceptance time so expired
// records remain readable without allowing a malformed record into guidance.
function validatePersistedState(state: State) {
  if (state.revision < 0) throw new Error('invalid-revision');
  const unique = (items: Array<{id?: string; shelterId?: string}>, key: 'id' | 'shelterId') => {
    const ids = items.map(item => text(item[key], 1, 100));
    if (new Set(ids).size !== ids.length) throw new Error('duplicate-record');
  };
  unique(state.reports, 'id'); unique(state.facilities, 'shelterId'); unique(state.controls, 'id'); unique(state.zones, 'id');
  for (const record of state.zones) validatePersistedZone(record);
  unique(state.overrides, 'id');
  for (const record of state.overrides) validatePersistedOverride(record);
  for (const report of state.reports) {
    const receivedAt = timestamp(report.receivedAt);
    const fields = validateReport({...report,consent:true}, Date.parse(receivedAt));
    if (Date.parse(timestamp(report.expiresAt)) !== Date.parse(fields.observedAt) + OPERATIONS_POLICY.reportHours * 3600000 ||
      report.history.length < 1 || report.history.length > 40) throw new Error('invalid-report-period');
    let previous = Date.parse(receivedAt);
    report.history.forEach((entry, index) => {
      if (!entry || !['pending','approved','rejected','withdrawn'].includes(entry.state)) throw new Error('invalid-history');
      const at = Date.parse(timestamp(entry.at));
      if (at < previous || (index === 0 && (at !== previous || entry.state !== 'pending'))) throw new Error('invalid-history');
      if (index > 0) {
        noContact(text(entry.source, 5, 250));
        if (entry.state === 'pending' || (entry.state === 'approved' &&
          (!['pending','approved'].includes(report.history[index-1].state) || at >= Date.parse(report.expiresAt)))) throw new Error('invalid-history-transition');
      }
      previous = at;
    });
    const last = report.history.at(-1)!;
    if (last.state !== report.state) throw new Error('invalid-review-state');
    if (report.state !== 'pending' && (timestamp(report.reviewedAt) !== timestamp(last.at) || report.reviewSource !== last.source)) throw new Error('invalid-review');
    if (report.state === 'approved') {
      noContact(text(report.summary, 2, 100));
      if (previous >= Date.parse(report.expiresAt)) throw new Error('invalid-approval-time');
    }
    if (report.submission && receiptHash(JSON.stringify(fields)) !== report.submission.payloadHash) throw new Error('invalid-receipt-payload');
  }
  for (const check of state.facilities) validateFacilityCheck(check, Date.parse(timestamp(check.checkedAt)));
  for (const control of state.controls) {
    const normalized = validateControl({...control,synthetic:false,historical:false}, Date.parse(timestamp(control.reviewedAt)));
    if (!isDeepStrictEqual(control, JSON.parse(JSON.stringify(normalized)))) throw new Error('invalid-control-evidence');
  }
}
export class OperationsStore {
  private serial: Promise<unknown> = Promise.resolve();
  constructor(private path: string, private clock = Date.now) {}
  mediaDirectory(){return this.path+'.media';}
  private async load(): Promise<State> {
    try {
      if((await stat(this.path)).size>4*1024*1024)throw new Error('oversized-state');
      const state = JSON.parse(await readFile(this.path, 'utf8'));
      if (state && state.zones === undefined) state.zones = [];
      if (state && state.overrides === undefined) state.overrides = [];
      if (!Array.isArray(state?.zones) || state.zones.length > OPERATIONS_POLICY.maxRecords) throw new Error('invalid');
      if (!Array.isArray(state.overrides) || state.overrides.length > OPERATIONS_POLICY.maxRecords) throw new Error('invalid');
      if (state.version !== 1 || !Number.isSafeInteger(state.revision) || !Array.isArray(state.reports) || !Array.isArray(state.facilities) || !Array.isArray(state.controls)) throw new Error('invalid');
      if ([state.reports,state.facilities,state.controls].some(items=>items.length>OPERATIONS_POLICY.maxRecords) ||
        state.reports.some((r:any)=>!r || !validPoint(r) || !['pending','approved','rejected','withdrawn'].includes(r.state) || !Array.isArray(r.history) || !Number.isFinite(Date.parse(r.receivedAt)) || !Number.isFinite(Date.parse(r.observedAt)) || !Number.isFinite(Date.parse(r.expiresAt))) ||
        state.facilities.some((f:any)=>!f || typeof f.shelterId!=='string' || !['open','closed','unknown'].includes(f.operation) || !Number.isFinite(Date.parse(f.expiresAt))) ||
        state.controls.some((c:any)=>!c || typeof c.id!=='string' || !Number.isFinite(Date.parse(c.validUntil)) || !c.zone)) throw new Error('invalid');
      const identities = new Set<string>();
      for (const report of state.reports as CitizenReport[]) {
        if (!report.submission) continue; // Existing version-1 records remain readable.
        const identity = report.submission;
        if (!/^[a-f0-9]{32}$/.test(identity.requestId) || !/^[a-f0-9]{64}$/.test(identity.tokenHash) ||
          !/^[a-f0-9]{64}$/.test(identity.payloadHash) || identities.has(identity.requestId)) throw new Error('invalid-receipt-metadata');
        identities.add(identity.requestId);
      }
      validatePersistedState(state);
      return state;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {version:1,revision:0,reports:[],facilities:[],controls:[],zones:[],overrides:[]};
      throw new OperationUnavailableError('제보·검토 저장소를 확인할 수 없어 안내를 보류합니다.');
    }
  }
  private change<T>(operation: (state: State, now: number) => T, skipUnchanged=false): Promise<T> {
    const run = this.serial.then(async () => {
      const state = await this.load(), now = this.clock(), cutoff = now - OPERATIONS_POLICY.retentionDays * 86400000;
      const original=skipUnchanged?JSON.stringify(state):'';
      state.reports = state.reports.filter(r => Date.parse(r.receivedAt) > cutoff);
      state.facilities = state.facilities.filter(f => Date.parse(f.expiresAt) > cutoff);
      state.controls = state.controls.filter(c => Date.parse(c.validUntil) > cutoff);
      state.zones = state.zones.filter(z => Date.parse(z.zone.expiresAt ?? '') > cutoff);
      state.overrides = state.overrides.filter(o => Date.parse(o.expiresAt) > cutoff);
      const result = operation(state, now);
      if(skipUnchanged&&JSON.stringify(state)===original)return result;
      state.revision++;
      const serialized=JSON.stringify(state);
      if(Buffer.byteLength(serialized)>4*1024*1024)throw new OperationUnavailableError('제보·근거 저장 용량을 초과했습니다. 접수 완료가 아닙니다.');
      const tmp = this.path + '.' + randomUUID() + '.tmp';
      try {
        await mkdir(dirname(this.path), {recursive:true});
        const file = await open(tmp, 'wx', 0o600);
        try { await file.writeFile(serialized); await file.sync(); } finally { await file.close(); }
        await rename(tmp, this.path);
      } catch {
        // Never return OS paths or a false acceptance after a failed save.
        await rm(tmp, {force:true}).catch(() => {});
        throw new OperationUnavailableError('제보·검토 저장소에 저장하지 못했습니다. 접수 완료가 아닙니다. 같은 요청의 접수 상태를 먼저 조회해 주세요.');
      }
      return result;
    });
    this.serial = run.catch(() => {}); return run;
  }
  async purgeRetainedRecords() { await this.change(()=>undefined,true); }
  async submit(body: unknown) {
    return this.change((state, now) => {
      const input = validateReport(body, now);
      if (state.reports.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('제보 수용량에 도달했습니다. 운영자에게 확인해 주세요.');
      const at = new Date(now).toISOString(), id = randomUUID();
      const report: CitizenReport = {...input,id,receivedAt:at,expiresAt:new Date(Date.parse(input.observedAt)+OPERATIONS_POLICY.reportHours*3600000).toISOString(),state:'pending',history:[{at,state:'pending'}]};
      state.reports.push(report); return {id,state:'pending',expiresAt:report.expiresAt};
    });
  }
  // All HTTP intake uses this method. Legacy submit() is retained only for
  // pre-existing internal fixtures; it is not exposed as an unprotected API.
  async submitOnce(body: unknown) {
    const credentials = requestCredentials(body);
    const fields = reportFields(body), payloadHash = receiptHash(JSON.stringify(fields));
    return this.change((state, now) => {
      const existing = state.reports.find(r => r.submission?.requestId === credentials.requestId);
      if (existing) {
        if (!ownsReceipt(existing, credentials.receiptToken)) throw receiptNotFound();
        if (existing.submission!.payloadHash !== payloadHash) throw new ReportReceiptError(409, 'submission_conflict', '같은 접수 요청의 내용이 바뀌었습니다. 기존 접수 상태를 먼저 확인해 주세요.');
        return { ...receiptView(existing, now), replayed: true };
      }
      const input = validateReport(body, now);
      if (state.reports.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('제보 수용량에 도달했습니다. 운영자에게 확인해 주세요.');
      const at = new Date(now).toISOString();
      const report: CitizenReport = { ...input, id: randomUUID(), receivedAt: at,
        expiresAt: new Date(Date.parse(input.observedAt) + OPERATIONS_POLICY.reportHours * 3600000).toISOString(),
        state: 'pending', history: [{ at, state: 'pending' }],
        submission: { requestId: credentials.requestId, tokenHash: receiptHash(credentials.receiptToken), payloadHash } };
      state.reports.push(report);
      return { ...receiptView(report, now), replayed: false };
    }, true);
  }
  async findReceipt(body: unknown) {
    const credentials = requestCredentials(body);
    // A lookup waits for already queued writes; it cannot mistake our own
    // in-flight durable write for a missing submission.
    await this.serial;
    const state = await this.load(), now = this.clock();
    const report = state.reports.find(r => r.submission?.requestId === credentials.requestId &&
      Date.parse(r.receivedAt) > now - OPERATIONS_POLICY.retentionDays * 86400000);
    if (!report || !ownsReceipt(report, credentials.receiptToken)) throw receiptNotFound();
    return receiptView(report, now);
  }
  async review(id: string, body: any) {
    return this.change((state, now) => {
      const report = state.reports.find(r => r.id === id);
      if (!report) throw new OperationInputError('제보를 찾을 수 없습니다.');
      if (!body || !['approved','rejected','withdrawn'].includes(body.state)) throw new OperationInputError('검토 상태를 확인하세요.');
      if (report.history.length >= 40) throw new OperationInputError('검토 이력 한도에 도달했습니다.');
      if (body.state === 'approved' && Date.parse(report.expiresAt) <= now) throw new OperationInputError('만료된 제보는 승인할 수 없습니다. 새 확인이 필요합니다.');
      if (body.state === 'approved' && !['pending','approved'].includes(report.state)) throw new OperationInputError('반려·철회한 제보는 다시 승인하지 않습니다.');
      const source = noContact(text(body.source, 5, 250)), at = new Date(now).toISOString();
      report.state = body.state; report.reviewedAt = at; report.reviewSource = source;
      if (body.state === 'approved') report.summary = noContact(text(body.summary, 2, 100));
      report.history.push({at,state:body.state,source}); return {id,state:report.state};
    });
  }
  async saveFacility(body: unknown) {
    return this.change((state, now) => { const check = validateFacilityCheck(body, now); const old = state.facilities.find(f => f.shelterId === check.shelterId);
      if (old && Date.parse(old.checkedAt) >= Date.parse(check.checkedAt)) throw new OperationInputError('기존 확인보다 최신 시각의 근거가 필요합니다.');
      if (!old && state.facilities.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('시설 확인 수용량 초과');
      state.facilities = state.facilities.filter(f => f.shelterId !== check.shelterId); state.facilities.push(check); return check; });
  }
  async saveControl(body: unknown) {
    return this.change((state, now) => { const control = validateControl(body, now);
      if (!state.controls.some(c => c.id === control.id) && state.controls.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('도형 수용량 초과');
      state.controls = state.controls.filter(c => c.id !== control.id); state.controls.push(control); return {id:control.id}; });
  }
  async withdrawControl(id: string) {
    return this.change(state => { if (!state.controls.some(c => c.id === id)) throw new OperationInputError('자료를 찾을 수 없습니다.'); state.controls = state.controls.filter(c => c.id !== id); return {id}; });
  }
  // 같은 묶음을 다시 확인하면 3시간을 새로 센다(id는 묶음 키에서 만든다).
  async saveConfirmedZone(body: unknown) {
    return this.change((state, now) => { const record = validateConfirmedZone(body, now);
      if (!state.zones.some(z => z.id === record.id) && state.zones.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('확인 구간 수용량 초과');
      state.zones = state.zones.filter(z => z.id !== record.id); state.zones.push(record); return {id:record.id,expiresAt:record.zone.expiresAt}; });
  }
  async withdrawConfirmedZone(id: string) {
    return this.change(state => { if (!state.zones.some(z => z.id === id)) throw new OperationInputError('확인 구간을 찾을 수 없습니다.'); state.zones = state.zones.filter(z => z.id !== id); return {id}; });
  }
  // 12-07 담당자 단계 올리기(올리기만). 같은 자리에서 다시 확인하면 3시간을 새로 세고 기록에 이어 적는다.
  async saveLevelOverride(body: unknown) {
    return this.change((state, now) => { const v = validateOverrideBody(body); let id = overrideId(v.lat, v.lng);
      // 12-07 Codex 점검: 화면에 보이는 기록(반경 3km)을 '다시 확인'·'더 올리기'하면 지금 조회 좌표로 새 기록이 생겼다
      // → 그 기록 id와 확인 시각을 받아 같은 기록(원래 중심)을 이어 적는다. 그 사이 다른 담당자가 바꿨으면 거절.
      const target = (body as any)?.id;
      if (target !== undefined) {
        const t = typeof target === 'string' ? state.overrides.find(o => o.id === target) : undefined;
        if (!t || !isActiveOverride(t, now)) throw new OperationInputError('다시 확인할 단계를 찾을 수 없거나 이미 끝났습니다. 새로 올려 주세요.');
        if ((body as any)?.confirmedAt !== t.confirmedAt) throw new OperationInputError('다른 담당자가 방금 이 단계를 바꿨습니다. 화면을 새로 고친 뒤 다시 확인하세요.');
        id = t.id; v.lat = t.lat; v.lng = t.lng; v.region = t.region;
      }
      const previous = state.overrides.find(o => o.id === id), active = isActiveOverride(previous, now);
      // 12-07 Codex 재점검: 같은 자리에 두 담당자가 동시에 새로 올리면 두 번째가 첫 기록의 사유·시간을 덮었다 → 걸려 있는 기록은 id·확인 시각으로만 잇는다.
      if (active && target === undefined) throw new OperationInputError('다른 담당자가 이 자리를 이미 올려 두었습니다. 화면을 새로 고친 뒤 다시 확인하세요.');
      if (!previous && state.overrides.length >= OPERATIONS_POLICY.maxRecords) throw new OperationInputError('단계 올리기 수용량 초과');
      // 이미 올려 둔 단계보다 낮은 단계로 '다시 확인'하는 것도 내리기이므로 막는다(해제 후 다시 올리기).
      if (active && levelRank(v.level) < levelRank(previous!.level)) throw new OperationInputError('올려 둔 단계보다 낮출 수 없습니다. 해제한 뒤 다시 올리세요.');
      const at = new Date(now).toISOString();
      const record: LevelOverrideRecord = { id, lat: v.lat, lng: v.lng, radius: LEVEL_OVERRIDE_RADIUS_M, region: v.region, level: v.level, ruleLevel: v.ruleLevel,
        ...(v.aiLevel ? { aiLevel: v.aiLevel } : {}), actor: v.actor, reason: v.reason, confirmedAt: at, expiresAt: new Date(now + v.durationMin * 60000).toISOString(), durationMin: v.durationMin,
        history: [...(previous?.history ?? []), { at, actor: v.actor, action: active ? 'reconfirm' : 'raise', level: v.level, reason: v.reason, durationMin: v.durationMin }].slice(-60) as LevelOverrideRecord['history'] };
      state.overrides = state.overrides.filter(o => o.id !== id); state.overrides.push(record);
      return { item: record }; });
  }
  async releaseLevelOverride(id: string, body: unknown) {
    return this.change((state, now) => { const o = state.overrides.find(x => x.id === id);
      if (!o || !isActiveOverride(o, now)) throw new OperationInputError('올린 단계를 찾을 수 없거나 이미 끝났습니다.');
      // 12-07 Codex 점검: 담당자 A가 본 '주의'를 해제하는 사이 B가 '위험'으로 올렸으면 B의 단계까지 지워졌다 → 본 기록과 같을 때만.
      if ((body as any)?.confirmedAt !== o.confirmedAt) throw new OperationInputError('다른 담당자가 방금 이 단계를 바꿨습니다. 화면을 새로 고친 뒤 다시 확인하세요.');
      const actor = noContact(text((body as any)?.actor, 2, 20)), at = new Date(now).toISOString();
      o.releasedAt = at; o.history = [...o.history, { at, actor, action: 'release' as const, level: o.level, reason: '담당자 해제' }].slice(-60);
      return { item: o }; });
  }
  /** 관제용: 그 위치 반경 안에서 지금 걸린 단계 올리기(누가·왜 포함). */
  async activeLevelOverride(location: {lat:number;lng:number}) {
    await this.serial; const state = await this.load(), now = this.clock();
    return state.overrides.filter(o => isActiveOverride(o, now) && distanceMeters(location, o) <= o.radius).sort((a, b) => levelRank(b.level) - levelRank(a.level))[0] ?? null;
  }
  async operatorSnapshot() {
    await this.serial; const state = await this.load(), now = this.clock();
    return {...state,reports:state.reports.filter(r => now - Date.parse(r.receivedAt) < OPERATIONS_POLICY.retentionDays * 86400000)
      .map(({submission: _privateReceipt, ...report}) => report)};
  }
  async publicSnapshot(location?: {lat:number;lng:number}): Promise<CommunitySnapshot> {
    await this.serial; const state = await this.load(), now = this.clock();
    const reports = state.reports.map(r => reportHazard(r, now)).filter((r): r is NonNullable<typeof r> => !!r);
    const controls = state.controls.filter(c => Date.parse(c.availableAt) <= now && Date.parse(c.validFrom) <= now && Date.parse(c.validUntil) > now).map(c => c.zone);
    const zones = state.zones.filter(z => Date.parse(z.confirmedAt) <= now && Date.parse(z.zone.expiresAt ?? '') > now).map(z => z.zone);
    const hazards = [...reports,...controls,...zones];
    const pendingCount = state.reports.filter(r => reportStatus(r, now) === 'pending').length;
    // 12-07 조회 위치 반경 안의 담당자 단계(여럿이면 가장 높은 것). 이름·사유는 내보내지 않는다.
    const near = location ? state.overrides.filter(o => isActiveOverride(o, now) && distanceMeters(location, o) <= o.radius).sort((a, b) => levelRank(b.level) - levelRank(a.level))[0] : undefined;
    const levelOverride: PublicLevelOverride | undefined = near ? { level: near.level, confirmedAt: near.confirmedAt, expiresAt: near.expiresAt } : undefined;
    return {revision:state.revision,fetchedAt:new Date(now).toISOString(),pendingCount,hazards:location?hazards.filter(z => z.footprint || distanceMeters(location,z) <= 5000):hazards,
      facilities:state.facilities.filter(f => Date.parse(f.checkedAt) <= now && Date.parse(f.expiresAt) > now),...(levelOverride ? { levelOverride } : {})};
  }
}
