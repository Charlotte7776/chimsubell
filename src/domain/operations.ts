import type { LiveRoute, RiskZone, Shelter } from '../types';
import { distanceMeters, validPoint } from './routing';

export type ReportState = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export interface CitizenReport {
  attachments?: import('./reportMedia').ReportMediaMeta[];
  id: string; type: '침수' | '통제' | '지하차도'; lat: number; lng: number;
  description: string; observedAt: string; receivedAt: string; expiresAt: string;
  state: ReportState; summary?: string; reviewedAt?: string; reviewSource?: string;
  history: Array<{ at: string; state: ReportState; source?: string }>;
  // Server-only hashes. Never put the receipt secret into snapshots or disk.
  submission?: { requestId: string; tokenHash: string; payloadHash: string };
}
export interface ReportReceipt {
  id: string; state: ReportState | 'expired'; receivedAt: string; expiresAt: string;
  reviewedAt?: string;
}
export interface ReportRequestRef { requestId: string; receiptToken: string; createdAt: string }
export const validReportRequestRef = (value: any): value is ReportRequestRef => !!value &&
  typeof value.requestId === 'string' && /^[a-f0-9]{32}$/.test(value.requestId) &&
  typeof value.receiptToken === 'string' && /^[a-f0-9]{64}$/.test(value.receiptToken);
export interface FacilityCheck {
  shelterId: string; operation: 'open' | 'closed' | 'unknown'; remainingPlaces: number | null;
  entrance?: {lat: number; lng: number}; access: 'accessible' | 'blocked' | 'unknown';
  checkedAt: string; expiresAt: string; source: string;
  // 11-12 관제 입력 '혼잡'(빈자리 숫자 없이). 마감은 remainingPlaces 0 으로 둔다(경로 안내 보류 규칙 재사용).
  crowding?: 'busy';
  // 11-19 '침수됨'(access 'blocked'과 함께). 추천에서 빼고 이유를 보여 준다.
  flooded?: true;
}
// 11-12 앱 시설 카드용 한 줄 상태: 재난문자 자동 연결 또는 관제 입력. 근거가 없으면 null.
export function facilityLiveStatus(check: FacilityCheck | undefined, now = Date.now()) {
  if (!usableFacilityCheck(check, now)) return null;
  const via = check.source.startsWith('재난문자') ? '재난문자 안내' : '관제 입력';
  const t = new Date(Date.parse(check.checkedAt) + 9 * 3600000), at = `${String(t.getUTCHours()).padStart(2,'0')}:${String(t.getUTCMinutes()).padStart(2,'0')}`;
  const [label, tone] = check.flooded ? [check.source.startsWith('재난문자') ? '침수 보고 · 확인 필요' : '침수됨 · 다른 시설 이용', 'flooded'] : check.operation === 'closed' ? ['운영 종료·폐쇄', 'closed'] : check.operation !== 'open' ? ['개방 미확인', 'unknown']
    : check.remainingPlaces === 0 ? ['마감 · 다른 시설 이용', 'full'] : check.crowding === 'busy' ? ['개방 · 혼잡', 'busy']
    : check.remainingPlaces !== null ? [`개방 · 남은 자리 약 ${check.remainingPlaces}명`, 'open'] : ['개방', 'open'];
  return { label, tone: tone as 'open' | 'busy' | 'full' | 'closed' | 'flooded' | 'unknown', via, at, source: check.source };
}
export interface ControlEvidence {
  id: string; zone: RiskZone; availableAt: string; validFrom: string; validUntil: string;
  sourceUrl: string; license: string; reviewedAt: string;
}
export interface CommunitySnapshot {
  reviewEnabled?: boolean;
  // 관제 웹 배지용 건수만 공개. 제보 원문·좌표는 운영자 인증 뒤에만 나간다.
  pendingCount?: number;
  revision: number; fetchedAt: string; hazards: RiskZone[]; facilities: FacilityCheck[];
  // 12-07 관제 담당자가 올린 단계(조회 위치 반경 안, 올리기만·3시간). 이름·사유는 공개하지 않는다.
  levelOverride?: { level: '주의' | '경계' | '위험'; confirmedAt: string; expiresAt: string };
  /** 12-07 화면이 이 자료를 물어본 위치(서버 응답 아님, 받은 쪽에서 붙임). */
  forLocation?: { lat: number; lng: number };
}
export const OPERATIONS_POLICY = { reportHours: 2, retentionDays: 7, snapshotMinutes: 3, deliveryClockSkewMs:5000, maxRecords: 2000 } as const;
export function reportStatus(report: CitizenReport, now = Date.now()): ReportState | 'expired' {
  return Date.parse(report.expiresAt) <= now ? 'expired' : report.state;
}
export function reportHazard(report: CitizenReport, now = Date.now()): RiskZone | null {
  if (reportStatus(report, now) !== 'approved' || !report.summary || !report.reviewedAt || Date.parse(report.observedAt) > now) return null;
  return { id: 'citizen:' + report.id, type: report.type, lat: report.lat, lng: report.lng,
    name: report.summary, description: '시민 제보 · 운영자 검토 · 현장·공식 통제 추가 확인 필요',
    radius: 80, geometryKind: 'point', approximate: true, severity: 'warning',
    observedAt: report.observedAt, expiresAt: report.expiresAt, source: '시민 제보 · 운영자 검토(공식 경보 아님)' };
}
export function usableFacilityCheck(check: FacilityCheck | undefined, now = Date.now()): check is FacilityCheck {
  return !!check && Number.isFinite(Date.parse(check.checkedAt)) && Date.parse(check.checkedAt) <= now &&
    now < Date.parse(check.expiresAt) && Date.parse(check.expiresAt) - Date.parse(check.checkedAt) <= 24 * 3600000;
}
export function applyFacilityCheck(shelter: Shelter, check: FacilityCheck | undefined, now = Date.now()): Shelter {
  if (!usableFacilityCheck(check, now) || check.shelterId !== shelter.id) return { ...shelter, operationalEvidence: undefined };
  return { ...shelter, status: check.operation === 'closed' ? '폐쇄' : check.operation === 'open' ? '운영중' : '운영정보 미제공',
    operationalEvidence: check };
}
export function facilityEvidenceLines(shelter: Shelter, now = Date.now()): string[] {
  const check = shelter.operationalEvidence;
  if (!usableFacilityCheck(check, now)) return ['현재 개방 미확인', '실시간 남은 자리 미확인', '출입구·접근 가능 여부 미확인'];
  return [check.operation === 'open' ? '확인 시점 개방' : check.operation === 'closed' ? '확인 시점 폐쇄' : '개방 미확인',
    check.remainingPlaces === null ? (check.crowding === 'busy' ? '확인 시점 혼잡(남은 자리 숫자 미확인)' : '남은 자리 미확인') : `확인 시점 남은 자리 ${check.remainingPlaces}명(현재 보장 아님)`,
    check.access === 'accessible' ? '확인 시점 접근 가능' : check.access === 'blocked' ? '접근 차단 확인' : '접근 가능 여부 미확인',
    '확인 ' + new Date(check.checkedAt).toLocaleString('ko-KR'), '유효기한 ' + new Date(check.expiresAt).toLocaleString('ko-KR'), '근거: ' + check.source];
}
export function communityIsFresh(value: CommunitySnapshot | null, now = Date.now()) {
  const at = Date.parse(value?.fetchedAt ?? '');
  // Delivery metadata only: tolerate bounded device/server clock skew, never
  // relax observation times, operational evidence periods or report expiry.
  return Number.isFinite(at) && at <= now + OPERATIONS_POLICY.deliveryClockSkewMs && now - at <= OPERATIONS_POLICY.snapshotMinutes * 60000;
}
export function routeDestination(shelter: Shelter, now = Date.now()) {
  const check = shelter.operationalEvidence;
  return usableFacilityCheck(check, now) && check.entrance && validPoint(check.entrance) ? check.entrance : { lat: shelter.lat, lng: shelter.lng };
}
export function applyFacilityRouteGate(route:LiveRoute, check:FacilityCheck|undefined, destination:{lat:number;lng:number}, now=Date.now()):LiveRoute {
  const current=usableFacilityCheck(check,now),blocked=current&&(check.operation==='closed'||check.access==='blocked'||check.remainingPlaces===0);
  const wrongEntrance=current&&check.entrance&&distanceMeters(check.entrance,destination)>20;
  const detail=blocked?'시설 폐쇄·진입부 차단 또는 확인 시점 남은 자리 0명으로 이 시설 안내를 보류합니다.':wrongEntrance?'확인된 출입구와 목적지가 달라 시설 정보를 갱신한 뒤 다시 검사해야 합니다.':current?'확인 시점 시설 정보만 대조했습니다. 도착 시점 개방·수용은 보장하지 않습니다.':'유효한 시설 운영 확인 근거가 없습니다. 개방·남은 자리·실제 진입부를 별도 확인하세요.';
  const result={...route,safetyChecks:[...(route.safetyChecks??[]),{id:'facility' as const,label:'시설·진입부 확인',status:blocked?'blocked' as const:'unknown' as const,detail}]};
  return blocked||wrongEntrance?{...result,status:'unverified',safetyGrade:'안내 보류',selectedId:undefined,path:[],distanceKm:0,durationMinutes:0,avoidedHazards:0,message:detail}:result;
}
