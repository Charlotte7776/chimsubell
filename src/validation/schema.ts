import type { Geometry, Position } from 'geojson';

export const DATA_VERSION = 'rainpath-evidence-v1';
export type EvidenceKind = 'flood' | 'dry' | 'closure' | 'road' | 'observation';
export type Metric = 'rain1h' | 'forecast1h' | 'trafficCoverage';
export type Evidence = {
  id: string; kind: EvidenceKind; eventId: string; areaId: string; region: string;
  source: string; license: string; verified: boolean; synthetic: boolean;
  geometry: Geometry; startAt: string | null; endAt: string | null;
  availableAt: string | null; timePrecision: 'exact' | 'date' | 'unknown';
  depthM: number | null; metric?: Metric; value?: number | null; validAt?: string | null;
  sourceTime?: { start: string | null; end: string | null };
  from?: string; to?: string; direction?: 'both' | 'forward';
};
export type EvidenceBundle = {
  version: typeof DATA_VERSION; generatedAt: string; records: Evidence[];
  intake?: {manifestFile:string;manifestSha256:string;limits:Record<string,number>};
  files: { file: string; sha256: string; crs: string; count: number }[];
  rejected: { file: string; row: number; reason: string }[];
  warnings: string[];
};
export type Sample = { eventId: string; areaId: string; at: string; location: Position };
export type RouteCase = {
  id: string; eventId: string; at: string; originNode: string; destinationNode: string;
  // True only if the provider confirmed the completeness of the control snapshot.
  controlsComplete: boolean; controlsCheckedAt: string | null;
};
export type Experiment = {
  version: 1; title: string; cutoff: number; frozenAt: string;
  trainEventIds: string[]; testEventIds: string[]; samples: Sample[]; routeCases: RouteCase[];
  lookbackMinutes: number;
};

export function exactTime(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  // Require an explicit timezone. Do not silently use the developer PC's timezone.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text) || !Number.isFinite(Date.parse(text))) throw new Error('시각은 시간대가 포함된 ISO 8601 형식이어야 합니다: ' + text);
  const day = text.slice(0, 10), parts = day.split('-').map(Number);
  if (new Date(Date.UTC(parts[0], parts[1]-1, parts[2])).toISOString().slice(0,10) !== day) throw new Error('존재하지 않는 날짜: ' + day);
  return new Date(text).toISOString();
}
export function assertExperiment(x: Experiment) {
  if (x?.version !== 1 || !Array.isArray(x.samples) || !Array.isArray(x.routeCases) || !Array.isArray(x.trainEventIds) || !Array.isArray(x.testEventIds)) throw new Error('experiment v1 형식이 필요합니다.');
  if (!Number.isFinite(x.cutoff) || x.cutoff < 0 || x.cutoff > 100 || !exactTime(x.frozenAt)) throw new Error('고정한 임계값과 정책 고정시각이 필요합니다.');
  if (!(x.lookbackMinutes > 0 && x.lookbackMinutes <= 1440)) throw new Error('선행시간 평가 창은 1~1440분이어야 합니다.');
  if (x.trainEventIds.some(id => x.testEventIds.includes(id))) throw new Error('학습·시험에 같은 호우 사건을 넣을 수 없습니다.');
  const seen = new Set<string>();
  for (const s of x.samples) {
    if (!s.eventId || !s.areaId || !exactTime(s.at) || !Array.isArray(s.location) || s.location.length !== 2 || !s.location.every(Number.isFinite) || s.location[0]<124 || s.location[0]>132 || s.location[1]<32 || s.location[1]>39) throw new Error('평가 표본의 사건·구역·시각·한국 좌표를 확인하세요.');
    const key=JSON.stringify([s.eventId,s.areaId,exactTime(s.at)]);
    if(seen.has(key)) throw new Error('중복 평가 표본: '+key);
    seen.add(key);
    if(!x.testEventIds.includes(s.eventId)) throw new Error('표본은 선언된 시험 사건에 속해야 합니다.');
  }
  const ids=new Set<string>();
  for(const r of x.routeCases) {
    if(!r.id || ids.has(r.id) || !x.testEventIds.includes(r.eventId) || !exactTime(r.at) || !r.originNode || !r.destinationNode || typeof r.controlsComplete!=='boolean') throw new Error('경로 시험의 ID·사건·노드·시각·완전성 선언을 확인하세요.');
    if(r.controlsCheckedAt)exactTime(r.controlsCheckedAt);
    ids.add(r.id);
  }
}
