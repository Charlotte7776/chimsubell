// 11-23 전국 홍수위험지도 조회용 색인(20m 칸). 원본 SHP(전국 약 5GB)는 PC에서 미리 칸으로 바꾸고(scripts/build-flood-index.ts),
// 서버는 이 작은 파일만 읽어 "이 칸이 침수 예상 구역인가, 예상 깊이는 얼마인가"만 답한다. 원본 지도를 다시 배포하지 않는다.
// 칸 값 1바이트 = 깊이 단계(1~5 = N330~N334) | 지도 종류 비트(1 도시침수, 2 지방하천, 4 국가하천) << 3.
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { FLOOD_DEPTHS, FLOOD_MAP_SOURCE, FLOOD_MAP_SOURCE_URL, type FloodDepthCode, type FloodZoneHit } from './floodZones';

export const GRID_MAGIC = 'RPFLOOD1';
export type GridHeader = { version: 1; crs: { lat0: number; lon0: number; k0: number; fe: number; fn: number; name: string }; cell: number; tile: number; built: string; sources: string[]; frequency: 100 };
export const DEPTH_CODES: FloodDepthCode[] = ['N330', 'N331', 'N332', 'N333', 'N334'];
export const KIND_BITS: Array<[number, string]> = [[1, '도시침수'], [2, '지방하천 범람'], [4, '국가하천 범람']];

// 위경도 → 횡메르카토르(GRS80). 중부원점(5186)·UTM-K(5179) 등 매개변수로.
const A = 6378137, F = 1 / 298.257222101, E2 = 2 * F - F * F, EP2 = E2 / (1 - E2);
const rad = (d: number) => d * Math.PI / 180;
function meridian(phi: number) { const e4 = E2 * E2, e6 = e4 * E2; return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi) + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi) - (35 * e6 / 3072) * Math.sin(6 * phi)); }
export function toTM(lat: number, lng: number, p: GridHeader['crs']): [number, number] {
  const phi = rad(lat), lam = rad(lng - p.lon0), s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const N = A / Math.sqrt(1 - E2 * s * s), T = t * t, C = EP2 * c * c, Aa = lam * c;
  const x = p.fe + p.k0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120);
  const y = p.fn + p.k0 * (meridian(phi) - meridian(rad(p.lat0)) + N * t * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
  return [x, y];
}
export const tileKey = (tx: number, ty: number) => tx * 100000 + ty;

// 11-23 관제 지도 겹치기: 깊이 단계별 색(얕을수록 연한 파랑). 투명도는 지도 글씨가 보이게.
export const OVERLAY_COLORS: Array<[number, number, number, number]> = [[0, 0, 0, 0], [96, 165, 250, 115], [59, 130, 246, 140], [37, 99, 235, 165], [30, 64, 175, 185], [23, 37, 84, 200]];
export type OverlayBox = { s: number; w: number; n: number; e: number; width: number; height: number };
export const OVERLAY_LIMITS = { maxPx: 1600, maxLatSpan: 0.6, maxLngSpan: 0.8 } as const;
/** 화면 범위 검사. 너무 넓은 범위(시·도 단위 이상)는 칸이 화면 1점보다 작아 의미가 없으니 그리지 않는다. */
export function parseOverlayBox(q: Record<string, unknown>): OverlayBox | { error: string } {
  const num = (k: string) => Number(q[k]);
  const box = { s: num('s'), w: num('w'), n: num('n'), e: num('e'), width: Math.round(num('width')), height: Math.round(num('height')) };
  if (![box.s, box.w, box.n, box.e, box.width, box.height].every(Number.isFinite)) return { error: '범위 값이 올바르지 않습니다.' };
  if (box.n <= box.s || box.e <= box.w) return { error: '범위 값이 올바르지 않습니다.' };
  if (box.width < 1 || box.height < 1 || box.width > OVERLAY_LIMITS.maxPx || box.height > OVERLAY_LIMITS.maxPx) return { error: '이미지 크기가 올바르지 않습니다.' };
  if (box.n - box.s > OVERLAY_LIMITS.maxLatSpan || box.e - box.w > OVERLAY_LIMITS.maxLngSpan) return { error: 'too-wide' };
  return box;
}

export class FloodGridIndex {
  private dir = new Map<number, [number, number]>(); // key → [offset, length]
  private cache = new Map<number, Uint8Array>();
  private constructor(private buf: Buffer, readonly header: GridHeader) {}
  static parse(buf: Buffer) {
    if (buf.toString('latin1', 0, 8) !== GRID_MAGIC) throw new Error('홍수 색인 형식이 아닙니다.');
    const hl = buf.readUInt32LE(8); const header = JSON.parse(buf.toString('utf8', 12, 12 + hl)) as GridHeader;
    const idx = new FloodGridIndex(buf, header); let o = 12 + hl; const n = buf.readUInt32LE(o); o += 4;
    for (let i = 0; i < n; i++, o += 16) idx.dir.set(tileKey(buf.readInt32LE(o), buf.readInt32LE(o + 4)), [buf.readUInt32LE(o + 8), buf.readUInt32LE(o + 12)]);
    return idx;
  }
  static async open(path: string) { return FloodGridIndex.parse(await readFile(path)); }
  get tiles() { return this.dir.size; }
  cellValue(lat: number, lng: number) {
    const [x, y] = toTM(lat, lng, this.header.crs), cs = this.header.cell, ts = this.header.tile;
    const cx = Math.floor(x / cs), cy = Math.floor(y / cs), tx = Math.floor(cx / ts), ty = Math.floor(cy / ts), key = tileKey(tx, ty);
    const loc = this.dir.get(key); if (!loc) return 0;
    let tile = this.cache.get(key);
    if (!tile) {
      tile = inflateRawSync(this.buf.subarray(loc[0], loc[0] + loc[1]));
      this.cache.set(key, tile); if (this.cache.size > 2000) this.cache.delete(this.cache.keys().next().value!);
    }
    return tile[(cy - ty * ts) * ts + (cx - tx * ts)];
  }
  /** 화면 범위를 RGBA 이미지로. 화면 점마다 가운데 위경도를 선형으로 잡아 칸 값을 읽는다(시·군 범위에선 지도 투영과 차이가 화면 1점 안팎). */
  renderOverlay(b: OverlayBox): Uint8Array {
    const out = new Uint8Array(b.width * b.height * 4);
    for (let py = 0; py < b.height; py++) {
      const lat = b.n - (py + 0.5) / b.height * (b.n - b.s);
      for (let px = 0; px < b.width; px++) {
        const lng = b.w + (px + 0.5) / b.width * (b.e - b.w);
        const d = this.cellValue(lat, lng) & 7; if (!d) continue;
        const c = OVERLAY_COLORS[Math.min(d, 5)], o = (py * b.width + px) * 4;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3];
      }
    }
    return out;
  }
  /** 전국 조회. 칸 크기(20m)만큼의 오차가 있다. 구역 밖 = 100년 빈도 지도상 잠기지 않는 곳(안전 보장은 아님). */
  lookup(lat: number, lng: number): FloodZoneHit {
    const base = { ok: true as const, frequency: 100 as const, source: FLOOD_MAP_SOURCE, sourceUrl: FLOOD_MAP_SOURCE_URL };
    const covered = lat >= 33 && lat <= 38.7 && lng >= 124.5 && lng <= 131.0;
    const v = covered ? this.cellValue(lat, lng) : 0, d = v & 7;
    if (!d) return { ...base, covered, inZone: false };
    const code = DEPTH_CODES[d - 1];
    return { ...base, covered: true, inZone: true, depthCode: code, depthLabel: FLOOD_DEPTHS[code].label, minDepthM: FLOOD_DEPTHS[code].minM, kinds: KIND_BITS.filter(([b]) => (v >> 3) & b).map(([, k]) => k) };
  }
}
