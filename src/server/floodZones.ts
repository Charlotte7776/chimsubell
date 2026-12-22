// 11-23 저지대·침수 예상 구역(멘토 조언 "경보~통제 사이 판단 근거 보강").
// 자료: 홍수위험지도(기후에너지환경부 한강홍수통제소) 시군구별 100년 빈도 도시침수지도·지방하천 범람지도 SHP.
//   출처 https://data.floodmap.go.kr · 공공누리 제4유형(출처 표시, 상업적 이용 금지, 변경 금지).
// 원칙: 원본 파일을 바꾸거나 다시 배포하지 않는다. 서버가 원본을 그대로 읽어 "이 점이 구역 안인가"만 판정한다.
// 이 지도는 제방이 무너지는 등 최악을 가정한 범위라 실제보다 넓다 → 위험 단계는 비가 올 때만 한 단계 올리는 데 쓴다(risk.ts).
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export type FloodDepthCode = 'N330' | 'N331' | 'N332' | 'N333' | 'N334';
export const FLOOD_DEPTHS: Record<FloodDepthCode, { label: string; minM: number }> = {
  N330: { label: '0.5m 미만', minM: 0 },
  N331: { label: '0.5~1m', minM: 0.5 },
  N332: { label: '1~2m', minM: 1 },
  N333: { label: '2~5m', minM: 2 },
  N334: { label: '5m 이상', minM: 5 },
};
export const FLOOD_MAP_SOURCE = '홍수위험지도(한강홍수통제소) 100년 빈도';
export const FLOOD_MAP_SOURCE_URL = 'https://data.floodmap.go.kr';

export type FloodZoneHit = {
  ok: true; covered: boolean; inZone: boolean;
  depthCode?: FloodDepthCode; depthLabel?: string; minDepthM?: number;
  kinds?: string[]; frequency: 100; source: string; sourceUrl: string;
};

// ── 좌표 변환: WGS84(위경도) → KGD2002 중부원점(EPSG:5186, GRS80, TM, 원점 38N 127E, 가산 200000/600000, k=1) ──
const A = 6378137, F = 1 / 298.257222101, E2 = 2 * F - F * F, EP2 = E2 / (1 - E2);
const rad = (d: number) => d * Math.PI / 180;
function meridian(phi: number) {
  const e4 = E2 * E2, e6 = e4 * E2;
  return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi) - (35 * e6 / 3072) * Math.sin(6 * phi));
}
const M0 = meridian(rad(38));
export function toEpsg5186(lat: number, lng: number): [number, number] {
  const phi = rad(lat), lam = rad(lng - 127);
  const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const N = A / Math.sqrt(1 - E2 * s * s), T = t * t, C = EP2 * c * c, Aa = lam * c;
  const x = 200000 + N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120);
  const y = 600000 + (meridian(phi) - M0 + N * t * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
  return [x, y];
}

// ── SHP(면)·DBF 읽기: 외부 라이브러리 없이 원본을 그대로 읽는다 ──
type Ring = { pts: Float64Array; box: [number, number, number, number] };
export type ShapeRecord = { box: [number, number, number, number]; rings: Ring[] };
export function readPolygonShp(buf: Buffer): ShapeRecord[] {
  const out: ShapeRecord[] = [];
  let off = 100;
  while (off + 8 <= buf.length) {
    const len = buf.readInt32BE(off + 4) * 2; const c = off + 8; off = c + len;
    if (len < 4 || off > buf.length) break;
    const type = buf.readInt32LE(c);
    if (type !== 5 && type !== 15 && type !== 25) { out.push({ box: [0, 0, 0, 0], rings: [] }); continue; } // 빈 도형 등은 자리만 차지
    const box: [number, number, number, number] = [buf.readDoubleLE(c + 4), buf.readDoubleLE(c + 12), buf.readDoubleLE(c + 20), buf.readDoubleLE(c + 28)];
    const nParts = buf.readInt32LE(c + 36), nPts = buf.readInt32LE(c + 40);
    const parts: number[] = []; for (let i = 0; i < nParts; i++) parts.push(buf.readInt32LE(c + 44 + i * 4));
    const p0 = c + 44 + nParts * 4;
    const rings: Ring[] = [];
    for (let i = 0; i < nParts; i++) {
      const s = parts[i], e = i + 1 < nParts ? parts[i + 1] : nPts;
      const pts = new Float64Array((e - s) * 2); let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let k = s; k < e; k++) {
        const x = buf.readDoubleLE(p0 + k * 16), y = buf.readDoubleLE(p0 + k * 16 + 8);
        pts[(k - s) * 2] = x; pts[(k - s) * 2 + 1] = y;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      rings.push({ pts, box: [minX, minY, maxX, maxY] });
    }
    out.push({ box, rings });
  }
  return out;
}
export function readDbfColumn(buf: Buffer, column: string): string[] {
  const n = buf.readUInt32LE(4), headerLen = buf.readUInt16LE(8), recLen = buf.readUInt16LE(10);
  let pos = 1, start = -1, width = 0;
  for (let d = 32; d + 32 <= headerLen && buf[d] !== 0x0d; d += 32) {
    const name = buf.toString('latin1', d, d + 11).replace(/\0.*$/, '').trim(); const w = buf[d + 16];
    if (name === column) { start = pos; width = w; }
    pos += w;
  }
  if (start < 0) return [];
  const values: string[] = [];
  for (let i = 0; i < n; i++) values.push(buf.toString('utf8', headerLen + i * recLen + start, headerLen + i * recLen + start + width).trim());
  return values;
}

// 짝홀 규칙: 바깥 고리와 구멍 고리를 모두 세면 구멍 안은 바깥으로 판정된다.
export function inRecord(x: number, y: number, rec: ShapeRecord) {
  if (x < rec.box[0] || x > rec.box[2] || y < rec.box[1] || y > rec.box[3]) return false;
  let inside = false;
  for (const r of rec.rings) {
    if (x < r.box[0] || x > r.box[2] || y < r.box[1] || y > r.box[3]) continue;
    const p = r.pts, n = p.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

type Layer = { kind: string; sgg: string; box: [number, number, number, number]; zones: Array<{ code: FloodDepthCode; rec: ShapeRecord }> };
const KIND_BY_PREFIX: Array<[RegExp, string]> = [[/^CFM_SGG_(\d{5})_100$/, '도시침수'], [/^RFM_SGG_RGN_(\d{5})_100$/, '지방하천 범람'], [/^NFM_SGG_(\d{5})_100$/, '국가하천 범람']];

export class FloodZoneIndex {
  private layers: Layer[] = [];
  get loaded() { return this.layers.length; }
  async load(dir: string) {
    let names: string[] = [];
    try { names = await readdir(dir); } catch { return this; }
    for (const name of names.filter(n => n.toLowerCase().endsWith('.shp'))) {
      const base = name.slice(0, -4); const kind = KIND_BY_PREFIX.find(([re]) => re.test(base));
      if (!kind) continue;
      try {
        const [shp, dbf] = await Promise.all([readFile(join(dir, name)), readFile(join(dir, base + '.dbf'))]);
        this.addLayer(kind[1], base.match(kind[0])![1], shp, dbf);
      } catch { /* 한 파일이 깨져도 나머지는 쓴다 */ }
    }
    return this;
  }
  addLayer(kind: string, sgg: string, shp: Buffer, dbf: Buffer) {
    const recs = readPolygonShp(shp), codes = readDbfColumn(dbf, 'SEG_CODE');
    const zones = recs.map((rec, i) => ({ code: codes[i] as FloodDepthCode, rec })).filter(z => z.code in FLOOD_DEPTHS && z.rec.rings.length);
    if (!zones.length) return;
    const box: [number, number, number, number] = [Math.min(...zones.map(z => z.rec.box[0])), Math.min(...zones.map(z => z.rec.box[1])), Math.max(...zones.map(z => z.rec.box[2])), Math.max(...zones.map(z => z.rec.box[3]))];
    this.layers.push({ kind, sgg, box, zones });
  }
  /** 이 위치가 100년 빈도 침수 예상 구역 안인지. 자료가 없는 지역이면 covered:false(모름, 안전 아님). */
  lookup(lat: number, lng: number): FloodZoneHit {
    const [x, y] = toEpsg5186(lat, lng);
    const base = { ok: true as const, frequency: 100 as const, source: FLOOD_MAP_SOURCE, sourceUrl: FLOOD_MAP_SOURCE_URL };
    const near = this.layers.filter(l => x >= l.box[0] - 3000 && x <= l.box[2] + 3000 && y >= l.box[1] - 3000 && y <= l.box[3] + 3000);
    let best: FloodDepthCode | undefined; const kinds = new Set<string>();
    for (const layer of near) for (const z of layer.zones) {
      if (!inRecord(x, y, z.rec)) continue;
      kinds.add(layer.kind);
      if (!best || FLOOD_DEPTHS[z.code].minM > FLOOD_DEPTHS[best].minM) best = z.code;
    }
    if (!best) return { ...base, covered: near.length > 0, inZone: false };
    return { ...base, covered: true, inZone: true, depthCode: best, depthLabel: FLOOD_DEPTHS[best].label, minDepthM: FLOOD_DEPTHS[best].minM, kinds: [...kinds] };
  }
}
