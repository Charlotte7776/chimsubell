// 11-23 홍수위험지도(100년 빈도) 침수 예상 구역: 원본 SHP 판정 + 올리기 전용 규칙.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FloodZoneIndex, readDbfColumn, readPolygonShp, toEpsg5186 } from '../src/server/floodZones';
import { assessRisk, FLOOD_ZONE_POLICY } from '../src/domain/risk';
import type { LiveFloodZone } from '../src/types';

// 작은 SHP(면) 만들기: 정사각형 바깥 고리 + 가운데 구멍 고리
function shp(rings: number[][][]) {
  const pts = rings.flat(); const content = 44 + rings.length * 4 + pts.length * 16;
  const b = Buffer.alloc(100 + 8 + content);
  b.writeInt32BE(9994, 0); b.writeInt32BE((100 + 8 + content) / 2, 24); b.writeInt32LE(1000, 28); b.writeInt32LE(5, 32);
  b.writeInt32BE(1, 100); b.writeInt32BE(content / 2, 104);
  const c = 108; b.writeInt32LE(5, c);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach((v, i) => b.writeDoubleLE(v, c + 4 + i * 8));
  b.writeInt32LE(rings.length, c + 36); b.writeInt32LE(pts.length, c + 40);
  let k = 0; rings.forEach((r, i) => { b.writeInt32LE(k, c + 44 + i * 4); k += r.length; });
  const p0 = c + 44 + rings.length * 4; pts.forEach((p, i) => { b.writeDoubleLE(p[0], p0 + i * 16); b.writeDoubleLE(p[1], p0 + i * 16 + 8); });
  return b;
}
function dbf(codes: string[]) {
  const headerLen = 32 + 32 + 1, recLen = 1 + 4; const b = Buffer.alloc(headerLen + codes.length * recLen + 1, 0x20);
  b.fill(0, 0, headerLen); b[0] = 3; b.writeUInt32LE(codes.length, 4); b.writeUInt16LE(headerLen, 8); b.writeUInt16LE(recLen, 10);
  b.write('SEG_CODE', 32, 'latin1'); b[32 + 11] = 0x43; b[32 + 16] = 4; b[64] = 0x0d;
  codes.forEach((c, i) => b.write(' ' + c, headerLen + i * recLen, 'latin1'));
  return b;
}
const [cx, cy] = toEpsg5186(34.888, 128.62);
const square = (h: number) => [[cx - h, cy - h], [cx - h, cy + h], [cx + h, cy + h], [cx + h, cy - h], [cx - h, cy - h]];

test('좌표 변환: 중부원점(38N 127E)은 (200000, 600000)', () => {
  const [x, y] = toEpsg5186(38, 127); assert.ok(Math.abs(x - 200000) < 0.001 && Math.abs(y - 600000) < 0.001);
  const [x2, y2] = toEpsg5186(38.0090, 127); assert.ok(Math.abs(y2 - 601000) < 5 && Math.abs(x2 - 200000) < 0.01); // 북쪽 약 1km
});

test('SHP·DBF를 그대로 읽고, 구멍 안은 구역 밖으로 판정', () => {
  const s = shp([square(500), square(100)]), d = dbf(['N331']);
  assert.equal(readPolygonShp(s)[0].rings.length, 2); assert.deepEqual(readDbfColumn(d, 'SEG_CODE'), ['N331']);
  const idx = new FloodZoneIndex(); idx.addLayer('도시침수', '48310', s, d);
  const lat = 34.888, lng = 128.62; // 정가운데 = 구멍
  assert.equal(idx.lookup(lat, lng).inZone, false);
  const ring = idx.lookup(34.888 + 0.0027, lng); // 북쪽 약 300m = 고리 안
  assert.equal(ring.inZone, true); assert.equal(ring.depthLabel, '0.5~1m'); assert.deepEqual(ring.kinds, ['도시침수']);
  const far = idx.lookup(37.5663, 126.9779); assert.equal(far.covered, false); assert.equal(far.inZone, false); // 자료 없는 지역 = 모름
});

test('깊은 쪽이 이긴다(도시침수·하천범람이 겹치면 더 깊은 값)', () => {
  const idx = new FloodZoneIndex();
  idx.addLayer('도시침수', '48310', shp([square(400)]), dbf(['N330']));
  idx.addLayer('지방하천 범람', '48310', shp([square(200)]), dbf(['N332']));
  const hit = idx.lookup(34.888, 128.62); assert.equal(hit.depthCode, 'N332'); assert.deepEqual(hit.kinds.sort(), ['도시침수', '지방하천 범람'].sort());
});

const now = Date.parse('2026-08-17T00:30:00+09:00'), at = new Date(now - 10 * 60000).toISOString();
const weather = (rain: number) => ({ ok: true, observedAt: at, currentRainfall: rain, forecastAt: new Date(now + 50 * 60000).toISOString(), expectedRainfall1h: Math.min(rain, 20) });
const traffic = { ok: true, fetchedAt: new Date(now - 60000).toISOString(), items: [] };
const zone = (minDepthM: number): LiveFloodZone => ({ ok: true, covered: true, inZone: true, depthLabel: minDepthM >= 0.5 ? '0.5~1m' : '0.5m 미만', minDepthM, kinds: ['도시침수'], source: '홍수위험지도' });

test('비 30mm 이상 + 0.5m 이상 구역이면 주의 → 경계(한 단계), 근거 한 줄', () => {
  const base = assessRisk({ weather: weather(35), river: { ok: false }, traffic }, now);
  const withZone = assessRisk({ weather: weather(35), river: { ok: false }, traffic, flood: zone(0.5) }, now);
  assert.equal(base.level, '주의'); assert.equal(withZone.level, '경계');
  assert.equal(withZone.floodZone?.raised, true);
  assert.equal(withZone.coverage, base.coverage); // 자료 충족률에 넣지 않음
  assert.ok(withZone.factors?.some(f => f.id === 'flood' && f.weight === 0 && !f.available));
});

test('비가 약하면 구역 안이어도 단계는 그대로(평소에 겁주지 않기)', () => {
  const r = assessRisk({ weather: weather(5), river: { ok: false }, traffic, flood: zone(1) }, now);
  assert.equal(r.level, '낮음'); assert.equal(r.floodZone?.raised, false); assert.ok(r.floodZone); // 표시는 하되 올리지 않음
});

test('얕은 구역(0.5m 미만)도 올린다(서울 침수흔적 검증 기준), 위험은 내리지 않는다', () => {
  assert.equal(assessRisk({ weather: weather(35), river: { ok: false }, traffic, flood: zone(0) }, now).level, '경계');
  assert.equal(assessRisk({ weather: weather(80), river: { ok: false }, traffic, flood: zone(1) }, now).level, '위험');
  assert.equal(assessRisk({ weather: weather(80), river: { ok: false }, traffic, flood: zone(1) }, now).floodZone?.raised, false);
  assert.equal(FLOOD_ZONE_POLICY.floor, 70);
});

test('홈 신호등 카드에 한 줄로 근거를 보여 준다', async () => {
  const React = (await import('react')).default; const { renderToStaticMarkup } = await import('react-dom/server');
  const { CurrentSituation } = await import('../src/components/CurrentSituation');
  const risk = assessRisk({ weather: weather(35), river: { ok: false }, traffic, flood: zone(0.5) }, now);
  const html = renderToStaticMarkup(React.createElement(CurrentSituation, { risk, disclosure: { pending: false, badges: [] } as never }));
  assert.match(html, /큰비 때 잠길 수 있는 곳 · 예상 0\.5~1m · 그래서 한 단계 올렸어요/);
});

test('전국 칸 색인: 칸 값(깊이|종류)을 그대로 읽고, 없는 칸은 구역 밖', async () => {
  const { FloodGridIndex, GRID_MAGIC, tileKey, toTM } = await import('../src/server/floodGrid');
  const { deflateRawSync } = await import('node:zlib');
  const crs = { lat0: 38, lon0: 127, k0: 1, fe: 200000, fn: 600000, name: 'KGD2002_Central_Belt_2010' };
  const [x, y] = toTM(34.888, 128.62, crs); assert.ok(Math.abs(x - toEpsg5186(34.888, 128.62)[0]) < 0.001);
  const cx = Math.floor(x / 20), cy = Math.floor(y / 20), tx = Math.floor(cx / 100), ty = Math.floor(cy / 100);
  const tile = new Uint8Array(10000); tile[(cy - ty * 100) * 100 + (cx - tx * 100)] = 2 | ((1 | 2) << 3); // 0.5~1m, 도시침수+지방하천
  const hj = Buffer.from(JSON.stringify({ version: 1, crs, cell: 20, tile: 100, built: 'test', sources: [], frequency: 100 }));
  const blob = deflateRawSync(tile), dirStart = 12 + hj.length, dataStart = dirStart + 4 + 16;
  const head = Buffer.alloc(dataStart); head.write(GRID_MAGIC, 0, 'latin1'); head.writeUInt32LE(hj.length, 8); hj.copy(head, 12); head.writeUInt32LE(1, dirStart);
  head.writeInt32LE(tx, dirStart + 4); head.writeInt32LE(ty, dirStart + 8); head.writeUInt32LE(dataStart, dirStart + 12); head.writeUInt32LE(blob.length, dirStart + 16);
  const g = FloodGridIndex.parse(Buffer.concat([head, blob])); void tileKey;
  const hit = g.lookup(34.888, 128.62); assert.equal(hit.inZone, true); assert.equal(hit.depthLabel, '0.5~1m'); assert.deepEqual(hit.kinds, ['도시침수', '지방하천 범람']);
  assert.equal(g.lookup(34.95, 128.7).inZone, false); assert.equal(g.lookup(34.95, 128.7).covered, true);
  assert.equal(g.lookup(40.5, 128.7).covered, false); // 국외
});

test('음성 안내: 단계 바로 뒤에 침수 예상 구역 문장, 연습 화면·구역 밖이면 없음', async () => {
  const { seniorSpeechScript } = await import('../src/domain/seniorSpeech');
  const raised = seniorSpeechScript('경계', '거제시', { flood: { raised: true } }).map(p => p.text);
  assert.equal(raised[2], '이곳은 큰비 때 잠길 수 있는 곳이라 한 단계 높여 알려 드립니다.');
  assert.ok(seniorSpeechScript('낮음', '거제시', { flood: { raised: false } }).some(p => p.text === '이곳은 큰비 때 잠길 수 있는 곳입니다.'));
  assert.ok(!seniorSpeechScript('경계', '거제시', { flood: null }).some(p => /잠길 수 있는/.test(p.text)));
  assert.ok(!seniorSpeechScript('경계', '거제시', { synthetic: true, flood: { raised: true } }).some(p => /잠길 수 있는/.test(p.text)));
  // 녹음이 없는 문장(id null) → 음성 엔진이 없는 폰에서는 건너뛴다(녹음과 섞지 않음)
  assert.equal(seniorSpeechScript('경계', '거제시', { flood: { raised: true } })[2].id, null);
});

test('구역 밖·자료 없음이면 아무것도 바뀌지 않는다', () => {
  const base = assessRisk({ weather: weather(35), river: { ok: false }, traffic }, now);
  const out = assessRisk({ weather: weather(35), river: { ok: false }, traffic, flood: { ok: true, covered: true, inZone: false } }, now);
  assert.equal(out.level, base.level); assert.equal(out.floodZone, undefined); assert.equal(out.factors?.length, base.factors?.length);
});
