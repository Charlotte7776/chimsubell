// 11-23 전국 검증: 행정안전부 침수흔적도(실제 침수된 곳) 전체가 홍수위험지도 100년 빈도 색인(flood-index.v1.bin) 안에 얼마나 들어가는가.
// 서울 검증(flood-criterion-seoul.ts)과 같은 질문을 전국으로. 기준 면적은 전국 국토 면적(100,413km²).
// 사용: npx tsx scripts/flood-criterion-national.ts <traces.jsonl> <flood-index.v1.bin> [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { FloodGridIndex } from '../src/server/floodGrid';

const [tracesPath, indexPath, outPath] = process.argv.slice(2);
const idx = FloodGridIndex.parse(readFileSync(indexPath));
const R = 6378137, D = 180 / Math.PI;
const toLL = (x: number, y: number): [number, number] => [(2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * D, (x / R) * D];
const LAND_KM2 = 100413; // 국토교통부 지적통계 2023 국토 면적(근사)
const CTPV: Record<string, string> = { '11': '서울', '26': '부산', '27': '대구', '28': '인천', '29': '광주', '30': '대전', '31': '울산', '36': '세종', '41': '경기', '42': '강원', '51': '강원', '43': '충북', '44': '충남', '45': '전북', '52': '전북', '46': '전남', '47': '경북', '48': '경남', '50': '제주' };

// 색인 전체의 구역 면적(검산용): 칸 값이 0이 아닌 칸 수 × 400m²
function zoneAreaKm2() {
  const anyIdx = idx as any; let any = 0, deep = 0;
  for (const [key] of anyIdx.dir as Map<number, [number, number]>) {
    const loc = anyIdx.dir.get(key); const tile = inflateRawSync(anyIdx.buf.subarray(loc[0], loc[0] + loc[1])) as Uint8Array;
    for (const v of tile) { const d = v & 7; if (d) { any++; if (d >= 2) deep++; } }
  }
  const c = idx.header.cell ** 2 / 1e6; return { any: any * c, deep: deep * c };
}

type Agg = { area: number; hit: number; hitDeep: number; hit50: number; polys: number; polyHit: number };
const mk = (): Agg => ({ area: 0, hit: 0, hitDeep: 0, hit50: 0, polys: 0, polyHit: 0 });
const groups = new Map<string, Agg>();
const add = (k: string, a: Agg) => { const g = groups.get(k) ?? mk(); g.area += a.area; g.hit += a.hit; g.hitDeep += a.hitDeep; g.hit50 += a.hit50; g.polys += a.polys; g.polyHit += a.polyHit; groups.set(k, g); };

function rings(wkt: string): Float64Array[] {
  const out: Float64Array[] = [];
  for (const m of wkt.matchAll(/\(([^()]+)\)/g)) {
    const nums = m[1].trim().split(/[\s,]+/).map(Number); out.push(Float64Array.from(nums));
  }
  return out;
}
function zoneAt(lat: number, lng: number) { const v = idx.cellValue(lat, lng); return v & 7; }
function near50(lat: number, lng: number) {
  const dl = 50 / 111000, dg = 50 / (111000 * Math.cos(lat / D));
  return [[0, 0], [dl, 0], [-dl, 0], [0, dg], [0, -dg]].some(([a, b]) => zoneAt(lat + a, lng + b) > 0);
}

let n = 0, skipped = 0, samples = 0;
const t0 = Date.now();
for (const line of readFileSync(tracesPath, 'utf8').split('\n')) {
  if (!line) continue; const it = JSON.parse(line); const rs = rings(String(it.GEOM ?? ''));
  if (!rs.length) { skipped++; continue; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rs) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
  if (!(x1 > x0 && y1 > y0) || x0 < 1.3e7 || x1 > 1.47e7) { skipped++; continue; }
  const cos = Math.cos(toLL((x0 + x1) / 2, (y0 + y1) / 2)[0] / D);
  // 칸 간격: 실제 거리 20m 이상, 폴리곤당 최대 약 2,500점
  const step = Math.max(20 / cos, Math.sqrt((x1 - x0) * (y1 - y0) / 2500));
  const cellKm2 = (step * cos) ** 2 / 1e6;
  const a = mk(); a.polys = 1;
  // 행 단위 주사선 채우기(짝홀 규칙)
  for (let y = y0 + step / 2; y < y1; y += step) {
    const xs: number[] = [];
    for (const r of rs) { const m = r.length / 2; for (let i = 0, j = m - 1; i < m; j = i++) { const yi = r[i * 2 + 1], yj = r[j * 2 + 1]; if ((yi > y) !== (yj > y)) xs.push(r[i * 2] + (y - yi) * (r[j * 2] - r[i * 2]) / (yj - yi)); } }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const s = Math.ceil((xs[k] - x0 - step / 2) / step);
      for (let x = x0 + step / 2 + s * step; x < xs[k + 1]; x += step) {
        const [lat, lng] = toLL(x, y); const d = zoneAt(lat, lng); samples++;
        a.area += cellKm2; if (d) a.hit += cellKm2; if (d >= 2) a.hitDeep += cellKm2; if (d || near50(lat, lng)) a.hit50 += cellKm2;
      }
    }
  }
  if (a.area === 0) { // 칸보다 작은 폴리곤: 중심 1점
    const [lat, lng] = toLL((x0 + x1) / 2, (y0 + y1) / 2); const d = zoneAt(lat, lng); const ar = Number(it.FLDN_AREA) / 1e6 || cellKm2;
    a.area = ar; if (d) a.hit = ar; if (d >= 2) a.hitDeep = ar; if (d || near50(lat, lng)) a.hit50 = ar; samples++;
  }
  a.polyHit = a.hit50 > 0 ? 1 : 0;
  const yr = Number(it.FLDN_YR); const dowa = Number(it.FLDN_DOWA);
  const cause = /태풍/.test(it.FLDN_DST_NM ?? '') ? '태풍' : /호우|장마|강우|폭우/.test(it.FLDN_DST_NM ?? '') ? '호우' : '기타·미상';
  const kind = /주택|건물|상가|도로|도심|시가|아파트|지하/.test(it.FLDN_CS_DTL_NM ?? '') ? '주택·도로 피해 포함' : /농경지|농작물|논|밭|하우스/.test(it.FLDN_CS_DTL_NM ?? '') ? '농경지만' : '내용 미상';
  add('전체', a);
  add('시도:' + (CTPV[String(it.STDG_CTPV_CD)] ?? String(it.STDG_CTPV_CD)), a);
  add('연도:' + (yr < 2005 ? '~2004' : yr < 2010 ? '2005~2009' : yr < 2015 ? '2010~2014' : yr < 2020 ? '2015~2019' : '2020~'), a);
  add('원인:' + cause, a);
  add('피해:' + kind, a);
  add('깊이:' + (!(dowa > 0) ? '미상' : dowa < 0.5 ? '0.5m 미만' : dowa < 1 ? '0.5~1m' : '1m 이상'), a);
  if (++n % 5000 === 0) console.log('…', n, '폴리곤', ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
const z = zoneAreaKm2(); const zoneShare = z.any / LAND_KM2, deepShare = z.deep / LAND_KM2;
console.log(`폴리곤 ${n}개(건너뜀 ${skipped}) · 표본점 ${samples} · 구역 면적 ${z.any.toFixed(0)}km²(국토의 ${(zoneShare * 100).toFixed(2)}%) · 0.5m 이상 ${z.deep.toFixed(0)}km²(${(deepShare * 100).toFixed(2)}%)\n`);
const rows = ['| 묶음 | 폴리곤 | 침수 면적 km² | 구역 안 면적 | 배수(÷국토 비율) | 0.5m 이상 구역 안 | 50m 허용 | 폴리곤 적중(50m) |', '|---|---|---|---|---|---|---|---|'];
const result: any[] = [];
for (const [k, g] of [...groups].sort((p, q) => p[0].localeCompare(q[0], 'ko'))) {
  const s = g.hit / g.area;
  rows.push(`| ${k} | ${g.polys} | ${g.area.toFixed(1)} | ${(s * 100).toFixed(1)}% | ${(s / zoneShare).toFixed(1)}배 | ${(g.hitDeep / g.area * 100).toFixed(1)}% | ${(g.hit50 / g.area * 100).toFixed(1)}% | ${(g.polyHit / g.polys * 100).toFixed(1)}% |`);
  result.push({ group: k, ...g, share: s, lift: s / zoneShare });
}
console.log(rows.join('\n'));
if (outPath) writeFileSync(outPath, JSON.stringify({ built: new Date().toISOString(), polygons: n, skipped, samples, zoneKm2: z, landKm2: LAND_KM2, groups: result }, null, 1));
