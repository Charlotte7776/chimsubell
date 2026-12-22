// 11-23 전국 홍수위험지도(100년 빈도) SHP → 20m 칸 조회 색인(src/server/floodGrid.ts 형식).
// 사용: npx tsx scripts/build-flood-index.ts <출력.bin> <종류비트>=<파일.shp> [...]   (종류비트 1 도시침수, 2 지방하천, 4 국가하천)
// - SHP는 .shx 색인으로 한 도형씩 읽는다(수 GB도 메모리에 다 올리지 않음).
// - 칸 중심이 면 안이면 그 칸을 채운다(짝홀 규칙, 구멍 반영). 겹치면 더 깊은 단계, 종류 비트는 합친다.
import { openSync, readSync, readFileSync, writeFileSync, fstatSync, closeSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { readDbfColumn } from '../src/server/floodZones';
import { GRID_MAGIC, tileKey, type GridHeader } from '../src/server/floodGrid';

const CELL = 20, TILE = 100;
const [out, ...specs] = process.argv.slice(2);
const tiles = new Map<number, Uint8Array>();
const DEPTH: Record<string, number> = { N330: 1, N331: 2, N332: 3, N333: 4, N334: 5 };
let crs: GridHeader['crs'] | null = null;

function prjParams(prj: string): GridHeader['crs'] {
  const num = (k: string) => Number((prj.match(new RegExp(`PARAMETER\\["${k}",(-?[\\d.]+)\\]`, 'i')) ?? [])[1]);
  const p = { lat0: num('Latitude_Of_Origin'), lon0: num('Central_Meridian'), k0: num('Scale_Factor'), fe: num('False_Easting'), fn: num('False_Northing'), name: (prj.match(/PROJCS\["([^"]+)"/) ?? [])[1] ?? '?' };
  if (!/Transverse_Mercator/i.test(prj) || Object.values(p).some(v => typeof v === 'number' && !Number.isFinite(v))) throw new Error('횡메르카토르 좌표계가 아닙니다: ' + prj.slice(0, 120));
  if (!/GRS_1980/i.test(prj)) throw new Error('GRS80 타원체가 아닙니다.');
  return p;
}

function setCell(cx: number, cy: number, depth: number, kind: number) {
  const tx = Math.floor(cx / TILE), ty = Math.floor(cy / TILE), key = tileKey(tx, ty);
  let t = tiles.get(key); if (!t) { t = new Uint8Array(TILE * TILE); tiles.set(key, t); }
  const i = (cy - ty * TILE) * TILE + (cx - tx * TILE), v = t[i];
  t[i] = Math.max(v & 7, depth) | (((v >> 3) | kind) << 3);
}

// 고리(ring) 하나씩 칸 중심이 안에 드는 칸을 뒤집는다(짝홀). 한 도형의 모든 고리를 마치면 홀수 번 뒤집힌 칸 = 면 안(구멍 반영).
// 전국 파일은 깊이 단계마다 도형 1개(수억 바이트)라 고리 단위로 처리해야 메모리·시간이 감당된다.
let parity = new Map<number, Uint8Array>();
function toggle(cx: number, cy: number) {
  const tx = Math.floor(cx / TILE), ty = Math.floor(cy / TILE), key = tileKey(tx, ty);
  let t = parity.get(key); if (!t) { t = new Uint8Array(TILE * TILE); parity.set(key, t); }
  t[(cy - ty * TILE) * TILE + (cx - tx * TILE)] ^= 1;
}
function rasterizeRing(body: Buffer, p0: number, s: number, e: number) {
  const m = e - s - 1; if (m < 2) return;
  const X = (k: number) => body.readDoubleLE(p0 + k * 16), Y = (k: number) => body.readDoubleLE(p0 + k * 16 + 8);
  const ex1 = new Float64Array(m), ey1 = new Float64Array(m), ex2 = new Float64Array(m), ey2 = new Float64Array(m), lo = new Float64Array(m), hi = new Float64Array(m);
  let n = 0, ymin = Infinity, ymax = -Infinity;
  let px = X(s), py = Y(s);
  for (let k = s + 1; k < e; k++) {
    const x = X(k), y = Y(k);
    if (y !== py) { ex1[n] = px; ey1[n] = py; ex2[n] = x; ey2[n] = y; lo[n] = Math.min(py, y); hi[n] = Math.max(py, y); if (lo[n] < ymin) ymin = lo[n]; if (hi[n] > ymax) ymax = hi[n]; n++; }
    px = x; py = y;
  }
  if (!n) return;
  const r0 = Math.ceil(ymin / CELL - 0.5), r1 = Math.ceil(ymax / CELL - 0.5); if (r1 <= r0) return; // 칸 중심을 하나도 지나지 않는 작은 고리
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lo[a] - lo[b]);
  let next = 0; const active: number[] = []; const xs: number[] = [];
  for (let cy = r0; cy < r1; cy++) {
    const y = (cy + 0.5) * CELL;
    while (next < n && lo[order[next]] <= y) active.push(order[next++]);
    xs.length = 0;
    for (let a = active.length - 1; a >= 0; a--) {
      const i = active[a];
      if (hi[i] <= y) { active[a] = active[active.length - 1]; active.pop(); continue; }
      xs.push(ex1[i] + (y - ey1[i]) * (ex2[i] - ex1[i]) / (ey2[i] - ey1[i]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.ceil(xs[k] / CELL - 0.5), b = Math.floor(xs[k + 1] / CELL - 0.5);
      for (let cx = a; cx <= b; cx++) toggle(cx, cy);
    }
  }
}
function commitRecord(depth: number, kind: number) {
  for (const [key, t] of parity) {
    const tx = Math.floor(key / 100000), ty = key % 100000;
    for (let i = 0; i < t.length; i++) if (t[i]) setCell(tx * TILE + (i % TILE), ty * TILE + Math.floor(i / TILE), depth, kind);
  }
  parity = new Map();
}

const sources: string[] = [];
for (const spec of specs) {
  const [kindStr, shpPath] = spec.split(/=(.*)/s); const kind = Number(kindStr); const base = shpPath.replace(/\.shp$/i, '');
  const p = prjParams(readFileSync(base + '.prj', 'utf8'));
  if (!crs) crs = p; else if (JSON.stringify({ ...crs, name: '' }) !== JSON.stringify({ ...p, name: '' })) throw new Error('좌표계가 서로 다릅니다: ' + shpPath);
  const codes = readDbfColumn(readFileSync(base + '.dbf'), 'SEG_CODE');
  const shx = readFileSync(base + '.shx'); const fd = openSync(shpPath, 'r'); const size = fstatSync(fd).size;
  const nRec = (shx.length - 100) / 8; let done = 0, skipped = 0; const t0 = Date.now();
  console.log(`${shpPath} · 도형 ${nRec}개 · ${(size / 1e9).toFixed(2)}GB · 깊이값 ${codes.length}개`);
  for (let r = 0; r < nRec; r++) {
    const off = shx.readInt32BE(100 + r * 8) * 2, len = shx.readInt32BE(104 + r * 8) * 2;
    const depth = DEPTH[codes[r]]; if (!depth) { skipped++; continue; }
    const head = Buffer.alloc(44); readSync(fd, head, 0, 44, off + 8);
    const type = head.readInt32LE(0); if (type !== 5 && type !== 15 && type !== 25) { skipped++; continue; }
    const nParts = head.readInt32LE(36), nPts = head.readInt32LE(40);
    const body = Buffer.alloc(nParts * 4 + nPts * 16);
    for (let got = 0; got < body.length;) got += readSync(fd, body, got, Math.min(body.length - got, 1 << 30), off + 8 + 44 + got); // 2GB 넘는 읽기 나눔
    const p0 = nParts * 4;
    for (let i = 0; i < nParts; i++) {
      rasterizeRing(body, p0, body.readInt32LE(i * 4), i + 1 < nParts ? body.readInt32LE((i + 1) * 4) : nPts);
      if (i % 20000 === 0) process.stdout.write(`\r  도형 ${r + 1}/${nRec} (${codes[r]}) · 고리 ${i}/${nParts} · ${((Date.now() - t0) / 1000).toFixed(0)}s   `);
    }
    commitRecord(depth, kind); done++;
    void len;
  }
  closeSync(fd);
  console.log(`\n  완료 ${done}개, 건너뜀 ${skipped}개 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  sources.push(shpPath.split(/[\\/]/).pop()!);
}
if (!crs) throw new Error('입력이 없습니다.');
// 쓰기: 머리 + 칸 묶음 목록 + 압축 묶음들
const header: GridHeader = { version: 1, crs, cell: CELL, tile: TILE, built: new Date().toISOString(), sources, frequency: 100 };
const hj = Buffer.from(JSON.stringify(header), 'utf8');
const entries = [...tiles.entries()].sort((a, b) => a[0] - b[0]).map(([key, t]) => ({ tx: Math.floor(key / 100000), ty: key % 100000, blob: deflateRawSync(t, { level: 9 }) }));
// tileKey는 음수 ty가 없다는 전제(국내 좌표는 모두 양수)
const dirStart = 12 + hj.length, dataStart = dirStart + 4 + entries.length * 16;
const head = Buffer.alloc(dataStart); head.write(GRID_MAGIC, 0, 'latin1'); head.writeUInt32LE(hj.length, 8); hj.copy(head, 12); head.writeUInt32LE(entries.length, dirStart);
let o = dataStart; entries.forEach((e, i) => { const d = dirStart + 4 + i * 16; head.writeInt32LE(e.tx, d); head.writeInt32LE(e.ty, d + 4); head.writeUInt32LE(o, d + 8); head.writeUInt32LE(e.blob.length, d + 12); o += e.blob.length; });
writeFileSync(out, Buffer.concat([head, ...entries.map(e => e.blob)]));
let cells = 0; for (const t of tiles.values()) for (const v of t) if (v) cells++;
console.log(`색인 ${out} · 칸 묶음 ${entries.length}개 · 채운 칸 ${cells.toLocaleString()}개(약 ${(cells * CELL * CELL / 1e6).toFixed(0)}km²) · ${(o / 1e6).toFixed(1)}MB`);
