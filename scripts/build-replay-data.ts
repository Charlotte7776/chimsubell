import fs from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { evaluateFrame, evaluateLabels } from '../src/domain/replay';
import { RISK_POLICY } from '../src/domain/risk';
import type { ReplayBundle, ReplayEvent, ReviewFacility } from '../src/domain/replay';
const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(app, '../../..');
const source = resolve(root, '04_데이터_가공/거제_시범지역_2026-09-06');
const output = resolve(root, '07_검증_보고서/과거호우_재생검증_2026-09-06');
const read = async (name: string) => JSON.parse(await fs.readFile(resolve(source, name), 'utf8'));
const manifest = await read('file_manifest.json');
const provenance: { file: string; sha256: string }[] = [];
async function verifiedRead(name: string) {
  const bytes = await fs.readFile(resolve(source, name));
  const hash = createHash('sha256').update(bytes).digest('hex');
  const original = manifest.files.find((f: any) => f.path.endsWith('/' + name));
  if (!original || original.sha256 !== hash) throw new Error('Source integrity mismatch: ' + name);
  provenance.push({ file: name, sha256: hash });
  return JSON.parse(bytes.toString('utf8'));
}
const events: ReplayEvent[] = [];
for (const [id, suffix, title] of [['geoje-2026', '202608150000_202608200000', '2026.08 거제 호우 · 관측 재생'], ['geoje-2024', '202409190000_202409230000', '2024.09 거제 호우 · 결측 비교']]) {
  const water = await verifiedRead(`hrfco_dokbong_waterlevel_${suffix}_normalized.json`);
  const gucheon = await verifiedRead(`hrfco_gucheon_rainfall_${suffix}_normalized.json`);
  const yeoncho = await verifiedRead(`hrfco_yeoncho_rainfall_${suffix}_normalized.json`);
  const rainIndex = (data: any) => new Map<string, number | null>(data.observations.map((r: any) => [r.timeKst, r.value]));
  const g = rainIndex(gucheon), y = rainIndex(yeoncho);
  events.push({ id, title, kind: 'observed', frames: water.observations.map((r: any) => ({ at: r.timeKst, waterLevel: r.value, gucheonMm: g.get(r.timeKst) ?? null, yeonchoMm: y.get(r.timeKst) ?? null, rainfall1h: null, forecast1h: null, blocked: null })),
    notes: ['보존된 관측 기록입니다. 당시 실제 수신 지연·발표된 예보·공식 경보 이력은 미확보입니다.', 'RF 단위는 mm, 누적 방식 미확인으로 통합 위험점수에는 사용하지 않습니다.', id === 'geoje-2024' ? '독봉교 수위 577개 시각은 모두 결측입니다.' : '2026년 관측 수위 721개. 도로 침수 깊이가 아닙니다.'] });
}
const water = await verifiedRead('geoje_waterlevel_stations.geojson');
const rain = await verifiedRead('geoje_rainfall_stations.geojson');
const station = water.features.find((f: any) => f.properties.wlobscd === '2503635').properties;
const shelters = await verifiedRead('shelters_pilot.geojson');
const tunnels = await verifiedRead('tunnels_geoje.geojson');
const facilities: ReviewFacility[] = [
  ...shelters.features.map((f: any) => ({ id: 'shelter-' + f.properties.id, name: f.properties.name, kind: 'shelter', lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], address: f.properties.address, detail: `등록 정원 ${f.properties.capacity ?? '미확인'}명 · 개방/출입구/과거 존재 미확인` })),
  ...tunnels.features.filter((f: any) => f.properties.inPilotBbox && f.properties['터널종류'] === '지하차도').map((f: any, i: number) => ({ id: 'underpass-' + i, name: f.properties['터널명'], kind: 'underpass', lat: f.geometry.coordinates[0][1], lng: f.geometry.coordinates[0][0], end: { lat: f.geometry.coordinates[1][1], lng: f.geometry.coordinates[1][0] }, address: f.properties['소재지지번주소'], flagged: f.properties.lengthConflict, detail: `원본 길이 ${f.properties.registeredLengthM}m · 두 좌표 직선 ${f.properties.endpointDistanceM}m · 검토용 근사선 · 실제 통제 미확인` })),
  ...[water.features.find((f: any) => f.properties.wlobscd === '2503635'), ...rain.features].map((f: any) => ({ id: 'station-' + (f.properties.wlobscd || f.properties.rfobscd), name: f.properties.obsnm, kind: f.properties.wlobscd ? 'water' : 'rain', lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], address: f.properties.addr, detail: '원본 관측소 위치 · 유역 연결/현장 좌표 미검증' }))
] as ReviewFacility[];
if (facilities.filter(f => f.kind === 'underpass').length !== 5) throw new Error('Underpass filter mismatch');
const bundle: ReplayBundle = { version: 1, generatedAt: new Date().toISOString(), sourceAsOf: '2026-09-06', events, facilities,
  thresholds: { attention: Number(station.attwl), warning: Number(station.wrnwl), alarm: Number(station.almwl), severe: Number(station.srswl), asOf: '2026-09-06' },
  sources: [
    { title: '홍수통제소 수위·강수', url: 'https://www.hrfco.go.kr/web/openapiPage/reference.do', meaning: '과거 10분 관측. 현재 메타데이터 수위 기준의 과거 유효성 미확인' },
    { title: '2026년 거제 호우 공식 사례', url: 'https://mcee.go.kr/home/web/board/read.do?boardId=1885060&boardMasterId=939&menuId=10598', meaning: '피해 발생의 사건 수준 근거. 정확한 침수 시각·경계 라벨은 아님' },
    { title: '국토교통부 터널·지하차도', url: 'https://www.data.go.kr/data/15081955/fileData.do', meaning: '2025-12-31 목록. 시작·끝 근사선이며 당시 도로망 아님' },
    { title: '행정안전부 임시주거시설', url: 'https://www.safetydata.go.kr/', meaning: '2026-09-06 캐시. 과거 시설 존재·개방·현재 잔여 정원 미확인' }
  ] };
await fs.mkdir(resolve(app, 'public/data'), { recursive: true });
await fs.mkdir(output, { recursive: true });
await fs.writeFile(resolve(app, 'public/data/geoje-replay.v1.json'), JSON.stringify(bundle));
const cases = events.map(event => {
  const valid = event.frames.filter(f => f.waterLevel !== null);
  const peak = valid.reduce((p, f) => !p || f.waterLevel! > p.waterLevel! ? f : p, null as typeof valid[number] | null);
  const strict = event.frames.map(f => evaluateFrame(event, f, bundle.thresholds));
  const assumed = event.frames.map(f => evaluateFrame(event, f, bundle.thresholds, true));
  return { eventId: event.id, frames: event.frames.length, validWater: valid.length, peakWater: peak ? { at: peak.at, value: peak.waterLevel, unit: 'm' } : null,
    strictPending: strict.filter(r => r.level === '판단 보류').length,
    assumedCurrentThreshold: { firstAlertAt: assumed.find(r => (r.score ?? -1) >= 65)?.evaluatedAt ?? null, alertFrames: assumed.filter(r => (r.score ?? -1) >= 65).length, maxScore: assumed.some(r => r.score !== null) ? Math.max(...assumed.map(r => r.score ?? 0)) : null, warning: '현재 기준을 과거 수위에 대입한 연구용 민감도 결과. 공식 경보 이력·실제 감지 성능이 아님.' },
    validation: evaluateLabels(event.frames.map(f => ({ eventId: event.id, areaId: 'dokbong-context-only', at: f.at, score: evaluateFrame(event, f, bundle.thresholds).score, truth: null, verified: false }))),
    leadTimeMinutes: null, routeSafety: 'not_evaluable_missing_historical_roads_closures_and_inundation_labels' };
});
const result = { generatedAt: new Date().toISOString(), ruleVersion: RISK_POLICY.version, cases, sourceHashes: provenance, conclusion: '실제 관측의 재현·규칙 반응 감사 완료. 침수 예측 정확도와 경로 안전성은 미검증.' };
await fs.writeFile(resolve(output, '실제사례_1차_검증결과.json'), JSON.stringify(result, null, 2));
await fs.writeFile(resolve(app, 'public/data/geoje-validation.v1.json'), JSON.stringify(result));
console.log(JSON.stringify({ facilities: facilities.length, cases }));
