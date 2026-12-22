// 11-23 침수 예상 구역 '기준' 정하기: 서울 실제 침수흔적(2010~2025)과 홍수위험지도 도시침수(30·50·80·100년 빈도)를 겹쳐 본다.
// 질문: 어느 빈도·어느 깊이를 기준으로 하면 실제 침수 장소를 많이 잡으면서(적중) 경보 범위는 좁은가(면적)?
// 사용: npx tsx scripts/flood-criterion-seoul.ts <빈도별 SHP 상위폴더(030,050,080,100)> <침수흔적 상위폴더(연도별 trace.shp)>
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { FloodZoneIndex, readDbfColumn, readPolygonShp, toEpsg5186 } from '../src/server/floodZones';

const [mapsDir, tracesDir] = process.argv.slice(2);
// 12개 구: 80년 빈도까지 네 빈도가 모두 있는 구만 비교(강남·서대문은 80년 빈도 없음)
const GU: Record<string, [string, number]> = { '11500': ['강서구', 41.44], '11530': ['구로구', 20.12], '11545': ['금천구', 13.02], '11650': ['서초구', 46.98], '11740': ['강동구', 24.59], '11620': ['관악구', 29.57], '11320': ['도봉구', 20.65], '11590': ['동작구', 16.35], '11440': ['마포구', 23.85], '11710': ['송파구', 33.87], '11560': ['영등포구', 24.55], '11380': ['은평구', 29.71] };
const guArea = Object.values(GU).reduce((s, g) => s + g[1], 0);

// ── EPSG:5179(UTM-K, GRS80, 원점 38N 127.5E, k=0.9996, 가산 1,000,000/2,000,000) 역변환 ──
const A = 6378137, F = 1 / 298.257222101, E2 = 2 * F - F * F, EP2 = E2 / (1 - E2);
const rad = (d: number) => d * Math.PI / 180, deg = (r: number) => r * 180 / Math.PI;
function meridian(phi: number) { const e4 = E2 * E2, e6 = e4 * E2; return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi) + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi) - (35 * e6 / 3072) * Math.sin(6 * phi)); }
function utmkToLatLng(x: number, y: number): [number, number] {
  const k0 = 0.9996, M = meridian(rad(38)) + (y - 2000000) / k0;
  const mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256)), e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1), C1 = EP2 * c * c, T1 = t * t, N1 = A / Math.sqrt(1 - E2 * s * s), R1 = A * (1 - E2) / (1 - E2 * s * s) ** 1.5, D = (x - 1000000) / (N1 * k0);
  const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
  const lng = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [deg(lat), 127.5 + deg(lng)];
}

// ── 빈도별 지도 ──
const freqs = ['030', '050', '080', '100'];
const maps: Record<string, FloodZoneIndex> = {}, zoneArea: Record<string, { any: number; deep: number }> = {};
function ringArea(p: Float64Array) { let a = 0; const n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) a += (p[j * 2] + p[i * 2]) * (p[j * 2 + 1] - p[i * 2 + 1]); return a / 2; } // 시계방향(바깥) = 양수
for (const f of freqs) {
  const idx = new FloodZoneIndex(); let any = 0, deep = 0;
  for (const code of Object.keys(GU)) {
    const base = join(mapsDir, f, `CFM_SGG_${code}_${f}`); if (!existsSync(base + '.shp')) continue;
    const shp = readFileSync(base + '.shp'), dbf = readFileSync(base + '.dbf');
    idx.addLayer('도시침수', code, shp, dbf);
    const recs = readPolygonShp(shp), codes = readDbfColumn(dbf, 'SEG_CODE');
    recs.forEach((r, i) => { const a = r.rings.reduce((s, ring) => s + ringArea(ring.pts), 0) / 1e6; any += a; if (codes[i] !== 'N330') deep += a; });
  }
  maps[f] = idx; zoneArea[f] = { any, deep };
}

// ── 침수흔적 표본점: 폴리곤 안 10m 격자(폴리곤마다 최대 400점, 작으면 중심 1점) ──
type Sample = { year: string; poly: number; lat: number; lng: number };
const samples: Sample[] = []; const polysByYear: Record<string, number> = {};
let polyId = 0;
function inside(x: number, y: number, rings: { pts: Float64Array }[]) { let ins = false; for (const r of rings) { const p = r.pts, n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins; } } return ins; }
for (const year of readdirSync(tracesDir).sort()) {
  const shpPath = join(tracesDir, year, 'trace.shp'); if (!existsSync(shpPath)) continue;
  const recs = readPolygonShp(readFileSync(shpPath)), adm = readDbfColumn(readFileSync(join(tracesDir, year, 'trace.dbf')), 'ADM_CD');
  recs.forEach((r, i) => {
    const gu = (adm[i] ?? '').slice(0, 5); if (!GU[gu] || !r.rings.length) return;
    const id = polyId++; polysByYear[year] = (polysByYear[year] ?? 0) + 1;
    const [x0, y0, x1, y1] = r.box; const w = x1 - x0, h = y1 - y0; const step = Math.max(10, Math.sqrt(w * h / 400));
    let n = 0;
    for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) if (inside(x, y, r.rings)) { const [lat, lng] = utmkToLatLng(x, y); samples.push({ year, poly: id, lat, lng }); n++; }
    if (!n) { const [lat, lng] = utmkToLatLng((x0 + x1) / 2, (y0 + y1) / 2); samples.push({ year, poly: id, lat, lng }); }
  });
}
// 좌표 변환 점검: UTM-K 원점 근처 → 위경도 → 중부원점
const [olat, olng] = utmkToLatLng(1000000, 2000000);
console.log(`점검 UTM-K(1000000,2000000) → ${olat.toFixed(6)}, ${olng.toFixed(6)} (기대 38, 127.5) · 중부원점 x=${toEpsg5186(olat, olng)[0].toFixed(1)}`);
console.log(`비교 대상 12개 구 면적 ${guArea.toFixed(1)}km² · 침수흔적 폴리곤 ${polyId}개 (연도별 ${JSON.stringify(polysByYear)}) · 표본점 ${samples.length}개\n`);

// ── 지표 ──
const rows: string[] = ['| 빈도 | 깊이 기준 | 경보 면적(12개 구 중) | 실제 침수 면적 적중 | 실제 침수 지점(폴리곤) 적중 | 2022년만 면적 적중 | 2010·2011년 면적 적중 |', '|---|---|---|---|---|---|---|'];
for (const f of freqs) for (const deepOnly of [false, true]) {
  const idx = maps[f]; const hitPoly = new Set<number>(), polyAll = new Set<number>(); let hit = 0, n22 = 0, h22 = 0, n10 = 0, h10 = 0;
  for (const s of samples) {
    const r = idx.lookup(s.lat, s.lng); const ok = r.inZone && (!deepOnly || (r.minDepthM ?? 0) >= 0.5);
    polyAll.add(s.poly); if (ok) { hit++; hitPoly.add(s.poly); }
    if (s.year === '2022') { n22++; if (ok) h22++; } if (s.year === '2010' || s.year === '2011') { n10++; if (ok) h10++; }
  }
  const area = deepOnly ? zoneArea[f].deep : zoneArea[f].any;
  rows.push(`| ${Number(f)}년 | ${deepOnly ? '0.5m 이상' : '전체'} | ${area.toFixed(1)}km² (${(area / guArea * 100).toFixed(1)}%) | ${(hit / samples.length * 100).toFixed(1)}% | ${(hitPoly.size / polyAll.size * 100).toFixed(1)}% | ${(h22 / Math.max(1, n22) * 100).toFixed(1)}% | ${(h10 / Math.max(1, n10) * 100).toFixed(1)}% |`);
}
console.log(rows.join('\n'));
// 근처(반경) 허용: 지도 칸 경계·GPS 오차를 감안해 50m 안에 구역이 있으면 적중으로 보는 경우(100년 빈도)
const near = (idx: FloodZoneIndex, lat: number, lng: number, m: number) => { for (const [dy, dx] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]]) { const r = idx.lookup(lat + dy / 111000, lng + dx / 91000); if (r.inZone) return true; } return false; };
let n50 = 0; for (const s of samples) if (near(maps['100'], s.lat, s.lng, 50)) n50++;
console.log(`\n참고 · 100년 빈도, 50m 안에 구역이 있으면 적중: ${(n50 / samples.length * 100).toFixed(1)}%`);
