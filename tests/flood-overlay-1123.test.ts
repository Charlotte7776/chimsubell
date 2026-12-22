import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { encodePng } from '../src/server/png';
import { FloodGridIndex, parseOverlayBox, OVERLAY_COLORS } from '../src/server/floodGrid';
import { floodOverlayUrl, floodOverlayVisible, floodPinBadge, FLOOD_OVERLAY_MAX_LEVEL } from '../src/domain/floodOverlay';

test('PNG: 서명·IHDR·IDAT 복원 값이 입력과 같다', () => {
  const w = 3, h = 2, rgba = new Uint8Array(w * h * 4); rgba.set([10, 20, 30, 40], 4); rgba.set([1, 2, 3, 255], 20);
  const png = encodePng(rgba, w, h);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.toString('latin1', 12, 16), 'IHDR'); assert.equal(png.readUInt32BE(16), 3); assert.equal(png.readUInt32BE(20), 2);
  const idatLen = png.readUInt32BE(33); assert.equal(png.toString('latin1', 37, 41), 'IDAT');
  const raw = inflateSync(png.subarray(41, 41 + idatLen)); assert.equal(raw.length, (w * 4 + 1) * h);
  assert.deepEqual([...raw.subarray(5, 9)], [10, 20, 30, 40]); assert.deepEqual([...raw.subarray(1 + 13 + 8, 1 + 13 + 12)], [1, 2, 3, 255]);
  assert.throws(() => encodePng(new Uint8Array(5), 3, 2));
});

test('화면 범위 검사: 잘못된 값 400, 너무 넓은 범위는 그리지 않음', () => {
  assert.ok('error' in parseOverlayBox({ s: 'x', w: 1, n: 2, e: 3, width: 10, height: 10 }));
  assert.ok('error' in parseOverlayBox({ s: 35, w: 128, n: 34, e: 129, width: 10, height: 10 }));
  assert.ok('error' in parseOverlayBox({ s: 35, w: 128, n: 35.1, e: 128.1, width: 5000, height: 10 }));
  assert.deepEqual(parseOverlayBox({ s: 35, w: 127, n: 37, e: 129, width: 100, height: 100 }), { error: 'too-wide' });
  const ok = parseOverlayBox({ s: '34.85', w: '128.58', n: '34.90', e: '128.65', width: '640', height: '480' });
  assert.ok(!('error' in ok)); assert.equal((ok as any).width, 640);
});

test('관제 지도 주소·확대 단계·핀 표시', () => {
  const url = floodOverlayUrl({ s: 34.85, w: 128.58, n: 34.9, e: 128.65 }, 640.4, 3000)!;
  assert.match(url, /^\/api\/flood-zone\/overlay\?/); assert.match(url, /width=640/); assert.match(url, /height=1600/);
  assert.equal(floodOverlayUrl({ s: 35, w: 128, n: 34, e: 129 }, 10, 10), null);
  assert.equal(floodOverlayVisible(FLOOD_OVERLAY_MAX_LEVEL), true); assert.equal(floodOverlayVisible(FLOOD_OVERLAY_MAX_LEVEL + 1), false);
  assert.equal(floodPinBadge({ ok: true, inZone: true, depthLabel: '0.5m 미만' }), '침수 예상 구역 · 0.5m 미만');
  assert.equal(floodPinBadge({ ok: true, inZone: false }), null, '구역 밖은 아무것도 붙이지 않는다(안전하다고 말하지 않음)');
  assert.equal(floodPinBadge(null), null);
});

test('시민 지도(MapPanel 기본값)에는 침수 예상 구역을 켜지 않고, 관제 화면만 켠다', () => {
  const panel = readFileSync(resolve('src/components/MapPanel.tsx'), 'utf8');
  assert.match(panel, /floodLayer=false/);
  const dash = readFileSync(resolve('src/Dashboard.tsx'), 'utf8');
  assert.match(dash, /<MapPanel[^>]*floodLayer/);
  for (const f of ['src/App.tsx', 'src/components/CitizenHome.tsx']) if (existsSync(resolve(f))) assert.doesNotMatch(readFileSync(resolve(f), 'utf8'), /floodLayer/);
});

const indexPath = resolve('..', '..', '.cache', 'floodmap', 'flood-index.v1.bin');
test('전국 색인으로 그린 이미지: 구역 칸은 깊이 색, 밖은 투명', { skip: !existsSync(indexPath) && '색인 파일 없음' }, () => {
  const grid = FloodGridIndex.parse(readFileSync(indexPath));
  const box = { s: 37.47, w: 126.92, n: 37.49, e: 126.94, width: 80, height: 80 }; // 서울 신림 부근
  const img = grid.renderOverlay(box);
  let colored = 0, mismatch = 0;
  for (let py = 0; py < box.height; py += 7) for (let px = 0; px < box.width; px += 7) {
    const lat = box.n - (py + 0.5) / box.height * (box.n - box.s), lng = box.w + (px + 0.5) / box.width * (box.e - box.w);
    const d = grid.cellValue(lat, lng) & 7, a = img[(py * box.width + px) * 4 + 3];
    if (a !== OVERLAY_COLORS[d][3]) mismatch++; if (a) colored++;
  }
  assert.equal(mismatch, 0); assert.ok(colored > 0, '신림 부근에는 구역이 있어야 한다');
});
