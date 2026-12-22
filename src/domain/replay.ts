import { assessRisk } from './risk';
import { selectRoute } from './routing';
import { referenceWaterStatus } from './river';
import type { LiveRiver, RiskZone, RouteCandidate } from '../types';

export type ReplayFrame = {
  at: string; waterLevel: number | null; gucheonMm: number | null; yeonchoMm: number | null;
  rainfall1h: number | null; forecast1h: number | null; blocked: boolean | null;
};
export type ReplayEvent = { id: string; title: string; kind: 'observed' | 'synthetic'; frames: ReplayFrame[]; notes: string[] };
export type ReviewFacility = { id: string; name: string; kind: 'shelter' | 'underpass' | 'water' | 'rain'; lat: number; lng: number; address: string; detail: string; flagged?: boolean; end?: { lat: number; lng: number } };
export type ReplayBundle = {
  version: number; generatedAt: string; sourceAsOf: string; events: ReplayEvent[]; facilities: ReviewFacility[];
  thresholds: { attention: number; warning: number; alarm: number; severe: number; asOf: string };
  sources: { title: string; url: string; meaning: string }[];
};

export function frameAt(event: ReplayEvent, at: number): ReplayFrame | null {
  // Never use the next observation or interpolate across missing observations.
  let selected: ReplayFrame | null = null;
  for (const frame of event.frames) {
    const time = Date.parse(frame.at);
    if (time <= at && (!selected || time > Date.parse(selected.at))) selected = frame;
  }
  return selected && at - Date.parse(selected.at) < 600_000 ? selected : null;
}

export function riverReferenceStatus(value: number | null, t: ReplayBundle['thresholds']): LiveRiver['status'] | undefined {
  return referenceWaterStatus(value,t);
}

export function evaluateFrame(event: ReplayEvent, frame: ReplayFrame, thresholds: ReplayBundle['thresholds'], retrospective = false) {
  const synthetic = event.kind === 'synthetic';
  const hasWater = frame.waterLevel !== null && Number.isFinite(frame.waterLevel);
  const risk = assessRisk({
    // HRFCO RF is not silently treated as hourly rainfall; daily totals are not used here either.
    weather: { ok: synthetic && frame.rainfall1h !== null, observedAt: frame.at,
      currentRainfall: synthetic ? frame.rainfall1h ?? undefined : undefined,
      expectedRainfall1h: synthetic ? frame.forecast1h ?? undefined : undefined,
      forecastAt: synthetic ? new Date(Date.parse(frame.at) + 3_600_000).toISOString() : null },
    river: { ok: hasWater, observedAt: frame.at, waterLevel: frame.waterLevel ?? undefined,
      stationName: synthetic ? '가상 독봉교 관측' : '독봉교 (현재 기준 소급 가정)', distanceKm: 0,
      status: riverReferenceStatus(frame.waterLevel, thresholds), thresholdAvailable: synthetic || retrospective, basinMatched: synthetic || retrospective },
    traffic: { ok: synthetic && frame.blocked !== null, fetchedAt: frame.at, items: synthetic && frame.blocked ? [syntheticHazard(frame)] : [] }
  }, Date.parse(frame.at));
  return { ...risk, scope: synthetic ? '가상 훈련 계산' : retrospective ? '현재 수위 기준을 소급한 민감도 실험' : '과거 기준 미확인 · 통합 판단 보류', officialWarning: null };
}

export function synthetic2019(): ReplayEvent {
  const start = Date.parse('2019-07-01T09:00:00+09:00');
  const frames = Array.from({ length: 37 }, (_, i): ReplayFrame => {
    const rain = i < 5 ? 0 : i < 12 ? (i - 4) * 7 : i < 21 ? 85 : i < 30 ? (30 - i) * 6 : 0;
    return { at: new Date(start + i * 600_000).toISOString(), waterLevel: +(1.4 + Math.max(0, 1 - Math.abs(i - 21) / 16) * 2).toFixed(2),
      gucheonMm: null, yeonchoMm: null, rainfall1h: i === 31 ? null : rain,
      forecast1h: i === 31 ? null : rain, blocked: i === 31 ? null : i >= 16 && i < 30 };
  });
  return { id: 'synthetic-2019', title: '2019 가정 · 호우와 통제 훈련', kind: 'synthetic', frames,
    notes: ['임의로 만든 2019-07-01 시나리오입니다. 당시 실제 호우·경보 기록이 아닙니다.', '가상 강수·수위·통제와 현재 지도를 사용합니다. 실제 이동 안내나 외부 알림을 보내지 않습니다.', '가상 예보는 매 시점 제공된 입력값으로 가정합니다. 실제 미래 관측값을 당겨 쓰지 않습니다.'] };
}

export function syntheticHazard(frame: ReplayFrame): RiskZone {
  return { id: 'training-block', name: '훈련용 가상 통제구역', type: '통제', severity: 'blocked',
    lat: 34.886, lng: 128.619, radius: 0, observedAt: frame.at, approximate: true,
    geometryKind: 'polygon', geometry: [{ lat: 34.885, lng: 128.617 }, { lat: 34.887, lng: 128.617 }, { lat: 34.887, lng: 128.621 }, { lat: 34.885, lng: 128.621 }],
    description: '논리 시험용 임의 도형. 실제 침수·도로 통제가 아님' };
}

export function trainingRoute(frame: ReplayFrame) {
  const candidate = (id: string, path: RouteCandidate['path'], durationMinutes: number): RouteCandidate => ({ id, path, durationMinutes, distanceKm: 1, roadNames: ['가상 시험 선분'], guides: [], hazardIds: [], reasons: [], status: 'candidate' });
  return selectRoute([
    candidate('training-direct', [{ lat: 34.886, lng: 128.614 }, { lat: 34.886, lng: 128.624 }], 4),
    candidate('training-detour', [{ lat: 34.886, lng: 128.614 }, { lat: 34.891, lng: 128.614 }, { lat: 34.891, lng: 128.624 }, { lat: 34.886, lng: 128.624 }], 9)
  ], frame.blocked ? [syntheticHazard(frame)] : [], { trafficOk: frame.blocked !== null, trafficAt: frame.at, severeRain: false, demo: true, now: Date.parse(frame.at) });
}

export type ValidationRow = { eventId: string; areaId: string; at: string; score: number | null; truth: boolean | null; verified: boolean; source?: string };
export function evaluateLabels(rows: ValidationRow[], cutoff = 65) {
  const labeled = rows.filter(r => r.verified && !!r.source && typeof r.truth === 'boolean');
  const identities = labeled.map(r => JSON.stringify([r.eventId, r.areaId, r.at]));
  if (new Set(identities).size !== identities.length) throw new Error('동일 사건·구역·시각의 중복 라벨은 먼저 정리해야 합니다.');
  const scoreValid = (r: ValidationRow) => r.score !== null && Number.isFinite(r.score) && r.score >= 0 && r.score <= 100;
  const predicted = labeled.filter(scoreValid);
  const tp = predicted.filter(r => r.truth && r.score! >= cutoff).length;
  const fn = predicted.filter(r => r.truth && r.score! < cutoff).length;
  const fp = predicted.filter(r => !r.truth && r.score! >= cutoff).length;
  const tn = predicted.filter(r => !r.truth && r.score! < cutoff).length;
  const ratio = (a: number, b: number) => b ? a / b : null;
  return { labeled: labeled.length, predicted: predicted.length, abstained: labeled.length - predicted.length,
    abstainedPositive: labeled.filter(r => r.truth && !scoreValid(r)).length,
    tp, fn, fp, tn, recall: ratio(tp, tp + fn), precision: ratio(tp, tp + fp), falsePositiveRate: ratio(fp, fp + tn),
    predictionCoverage: ratio(predicted.length, labeled.length),
    limitation: '확인된 시공간 라벨만 평가. 무제보는 비침수 라벨이 아님. 판단 보류를 별도 보고하며 전체 양성 누락 평가에도 포함해야 함.' };
}

export function assertEventDisjoint(train: string[], test: string[]) {
  if (test.some(id => new Set(train).has(id))) throw new Error('같은 호우 사건이 학습과 시험에 중복됩니다.');
}

export type HistoricalObservation = { observedAt: string; availableAt: string; value: number | null };
export function observationAsOf(rows: HistoricalObservation[], now: number, maxAgeMinutes: number) {
  // Original release/receipt time, not today's archive download time.
  const available = rows.filter(r => Date.parse(r.availableAt) <= now && Date.parse(r.observedAt) <= now)
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt) || Date.parse(b.availableAt) - Date.parse(a.availableAt));
  const latest = available[0];
  return latest && now - Date.parse(latest.observedAt) <= maxAgeMinutes * 60_000 ? latest : null;
}

export function eventLeadTime(rows: ValidationRow[], incident: { eventId: string; areaId: string; onsetAt: string; verified: boolean; source: string; lookbackMinutes: number }, cutoff = 65) {
  if (!incident.verified || !incident.source) return null;
  const onset = Date.parse(incident.onsetAt);
  if (!Number.isFinite(onset)) return null;
  const alerts = rows.filter(r => r.eventId === incident.eventId && r.areaId === incident.areaId && r.score !== null && Number.isFinite(r.score) && r.score >= cutoff && r.score<=100 && Date.parse(r.at) >= onset - incident.lookbackMinutes * 60_000 && Date.parse(r.at) <= onset).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return alerts.length ? (onset - Date.parse(alerts[0].at)) / 60_000 : null;
}
