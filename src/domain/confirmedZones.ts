// 11-19 담당자가 확정한 묶음 → 시민 앱 지도 "확인된 위험 구간"(시민 제보 목적: 집단 지성으로 위험 구간 알림).
// 거제 시연: 같은 브라우저의 관제 화면 → 시민 앱으로 이 기기 저장소를 통해 넘긴다(시연 표시).
// 11-20 실데이터: 관제가 "사건으로 등록"하면 서버(operationsStore)에 저장되어 모든 시민 앱 지도에 3시간 보인다.
// 원칙: 공식 재난문자 우선, 제보는 공식이 아직 다루지 않은 곳을 보완한다. 확인 없는 제보 묶음은 공개하지 않는다.
import type { RiskZone } from '../types';
import type { SignalCluster } from './signalClusters';

export const CONFIRMED_ZONES_KEY = 'rainpath.demo.confirmed-zones.v1';
export const CONFIRMED_ZONE_HOURS = 3;
export const CONFIRMED_ZONE_NAME = '확인된 위험 구간';

export type ConfirmedZoneInput = { clusterKey: string; lat: number; lng: number; radius: number; type: RiskZone['type']; place: string; reports: number; lastAt: string };

// 관제 묶음 → 서버로 보낼 최소 정보(제보 원문·AI 요약 전문은 보내지 않는다).
export function confirmedZoneInput(c: SignalCluster, summary: string): ConfirmedZoneInput {
  // 11-20 시민 카드는 짧게: "장소 주변 · 제보 N건"만(긴 AI 요약은 관제 화면에서만).
  const place = summary.split(' · ')[0].trim().slice(0, 24) || '제보 몰린 곳';
  const reports = c.signals.filter(s => s.kind === 'report').length;
  const type: RiskZone['type'] = c.signals.some(s => s.label.includes('지하차도')) ? '지하차도' : c.signals.some(s => s.label.includes('통제') || s.label.includes('통행')) ? '통제' : '침수';
  return { clusterKey: c.id, lat: c.lat, lng: c.lng, radius: c.radiusM, type, place, reports, lastAt: c.lastAt };
}

export function buildConfirmedZone(id: string, input: Omit<ConfirmedZoneInput, 'clusterKey'>, now = Date.now(), synthetic = true): RiskZone {
  return { id, type: input.type, lat: input.lat, lng: input.lng, radius: input.radius, geometryKind: 'point', approximate: true, severity: 'warning',
    name: CONFIRMED_ZONE_NAME, description: input.reports ? `${input.place} · 제보 ${input.reports}건` : input.place,
    source: (synthetic ? '시연 · ' : '') + '시민 제보 묶음 · 관제 담당자 확인(공식 경보 아님)',
    observedAt: input.lastAt, expiresAt: new Date(now + CONFIRMED_ZONE_HOURS * 3600000).toISOString() };
}

export function confirmedZoneFrom(c: SignalCluster, summary: string, now = Date.now(), synthetic = true): RiskZone {
  const { clusterKey: _key, ...input } = confirmedZoneInput(c, summary);
  return buildConfirmedZone('confirmed:' + c.id.slice(8, 80), input, now, synthetic);
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
// 11-26 Codex P2: 반경이 음수이거나 도형이 깨진 저장 항목 하나가 대피시설 순위 계산에서 예외를 내
// 시민 앱 전체가 오류 화면이 되고, 다시 열어도 같은 항목을 또 읽었다. 이 기기에서 만든 모양 그대로인 항목만 받는다.
const ZONE_TYPES: ReadonlyArray<RiskZone['type']> = ['침수', '통제', '지하차도'];
export function isValidConfirmedZone(z: unknown, now = Date.now()): z is RiskZone {
  if (!z || typeof z !== 'object') return false;
  const v = z as Partial<RiskZone> & { geometryKind?: unknown };
  return typeof v.id === 'string' && v.id.startsWith('confirmed:') && v.id.length <= 120
    && ZONE_TYPES.includes(v.type as RiskZone['type'])
    && typeof v.lat === 'number' && Number.isFinite(v.lat) && Math.abs(v.lat) <= 90
    && typeof v.lng === 'number' && Number.isFinite(v.lng) && Math.abs(v.lng) <= 180
    && typeof v.radius === 'number' && Number.isFinite(v.radius) && v.radius > 0 && v.radius <= 5000
    && v.geometry === undefined && (v.geometryKind === undefined || v.geometryKind === 'point')
    && typeof v.name === 'string' && typeof v.description === 'string'
    && Date.parse(v.expiresAt ?? '') > now;
}
export function readConfirmedZones(storage: Store | undefined, now = Date.now()): RiskZone[] {
  try {
    const list = JSON.parse(storage?.getItem(CONFIRMED_ZONES_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((z: unknown) => isValidConfirmedZone(z, now)) : [];
  } catch { return []; }
}
export function saveConfirmedZone(storage: Store | undefined, zone: RiskZone, now = Date.now()) {
  try { const rest = readConfirmedZones(storage, now).filter(z => z.id !== zone.id); storage?.setItem(CONFIRMED_ZONES_KEY, JSON.stringify([...rest, zone])); } catch { /* 저장 불가 */ }
}
export function clearConfirmedZones(storage: Store | undefined) { try { storage?.setItem(CONFIRMED_ZONES_KEY, '[]'); } catch { /* 저장 불가 */ } }
