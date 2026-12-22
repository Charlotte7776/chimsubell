import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCctvList, nearestCameras, camerasNear, knownCamera, resetCctvForTests, CCTV_POLICY } from '../src/server/itsCctv';
import { imageFromDataUrl, sanitizeJudgement, judgeCctvFrame } from '../src/server/cctvJudge';
import { readBaseline, saveBaseline } from '../src/server/cctvBaseline';
import { buildShelterContext, RiverTrend } from '../src/domain/shelterContext';
import { geojeShelterContexts, GEOJE_CONTEXT_DEMO_NOTE } from '../src/control/geojeShelterContextDemo';

const raw = { response: { data: [
  { cctvname: '[국도14] 거제 고현3교', coordx: 128.6235, coordy: 34.8853, cctvurl: 'http://cctvsec.ktict.co.kr/x/a.mp4' },
  { cctvname: '[국도14] 거제 계룡산교차로', coordx: 128.6143, coordy: 34.8934, cctvurl: 'http://cctvsec.ktict.co.kr/x/b.mp4' },
  { cctvname: '[국도5] 거제 하청면', coordx: 128.655, coordy: 34.9499, cctvurl: 'http://cctvsec.ktict.co.kr/x/c.mp4' },
  { cctvname: '좌표 없음', coordx: '', coordy: '', cctvurl: 'http://x/y.mp4' },
  { cctvname: '주소 없음', coordx: 128.6, coordy: 34.8, cctvurl: '' },
] } };

test('CCTV list keeps only rows with a name, coordinates and a stream URL', () => {
  const list = parseCctvList(raw);
  assert.equal(list.length, 3);
  assert.match(list[0].id, /^[0-9a-f]{16}$/);
  assert.equal(parseCctvList({ response: { data: raw.response.data[0] } }).length, 1); // 한 건이면 배열이 아닐 수 있다
});

test('nearest cameras: within 1km, closest first, no stream URL exposed', () => {
  const near = nearestCameras(parseCctvList(raw), { lat: 34.8806, lng: 128.6211 }); // 고현동 근처
  assert.deepEqual(near.map(c => c.name), ['[국도14] 거제 고현3교']);
  assert.ok(near[0].distanceKm > 0.4 && near[0].distanceKm < 0.7);
  assert.equal('url' in near[0], false);
});

test('without ITS_API_KEY or a list file the CCTV feature reports disabled', async () => {
  const saved = process.env.ITS_API_KEY, savedFile = process.env.CCTV_LIST_FILE; delete process.env.ITS_API_KEY; delete process.env.CCTV_LIST_FILE; resetCctvForTests();
  try { assert.deepEqual(await camerasNear({ lat: 34.88, lng: 128.62 }), { enabled: false, items: [] }); }
  finally { if (saved !== undefined) process.env.ITS_API_KEY = saved; if (savedFile !== undefined) process.env.CCTV_LIST_FILE = savedFile; resetCctvForTests(); }
});

test('when its.go.kr is unreachable, the uploaded list file is used (no live call without a key)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cctv-')), file = join(dir, 'list.json');
  writeFileSync(file, JSON.stringify(raw));
  const saved = process.env.ITS_API_KEY, savedFile = process.env.CCTV_LIST_FILE; delete process.env.ITS_API_KEY; process.env.CCTV_LIST_FILE = file; resetCctvForTests();
  try {
    const r = await camerasNear({ lat: 34.8806, lng: 128.6211 });
    assert.equal(r.enabled, true); assert.equal(r.items[0]?.name, '[국도14] 거제 고현3교');
    assert.ok(knownCamera(r.items[0].id));
    const id = r.items[0].id; resetCctvForTests();
    assert.ok(knownCamera(id), 'after a restart the camera is found without a list lookup first');
  } finally { if (saved !== undefined) process.env.ITS_API_KEY = saved; if (savedFile !== undefined) process.env.CCTV_LIST_FILE = savedFile; else delete process.env.CCTV_LIST_FILE; resetCctvForTests(); rmSync(dir, { recursive: true, force: true }); }
});

test('ITS open API daily limit: live list calls stop at the daily cap and the list is cached for hours', async () => {
  const saved = process.env.ITS_API_KEY, savedFile = process.env.CCTV_LIST_FILE, realFetch = globalThis.fetch;
  process.env.ITS_API_KEY = 'test-key'; delete process.env.CCTV_LIST_FILE; resetCctvForTests();
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return new Response(JSON.stringify(raw), { status: 200, headers: { 'content-type': 'application/json' } }); }) as typeof fetch;
  try {
    await camerasNear({ lat: 34.88, lng: 128.62 }); await camerasNear({ lat: 34.881, lng: 128.621 });
    assert.equal(calls, 1, 'same area within hours reuses the list');
    for (let i = 0; i < 60; i++) await camerasNear({ lat: 33 + Math.floor(i / 20) * 0.2, lng: 125 + (i % 20) * 0.2 + 0.05 }).catch(() => null);
    assert.equal(calls, CCTV_POLICY.maxLiveCallsPerDay, 'never more than the daily cap');
    assert.ok(CCTV_POLICY.listTtlMs >= 6 * 3600_000);
  } finally { globalThis.fetch = realFetch; if (saved !== undefined) process.env.ITS_API_KEY = saved; else delete process.env.ITS_API_KEY; if (savedFile !== undefined) process.env.CCTV_LIST_FILE = savedFile; resetCctvForTests(); }
});

test('frame input: JPEG data URL only, size-limited', () => {
  const ok = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
  assert.ok(imageFromDataUrl(ok));
  assert.equal(imageFromDataUrl('data:image/png;base64,' + 'A'.repeat(4000)), null);
  assert.equal(imageFromDataUrl('data:image/jpeg;base64,' + 'A'.repeat(200_000)), null);
  assert.equal(imageFromDataUrl(42), null);
});

test('AI judgement: flood stage 0-4 with a reference object, fixed labels, short note', () => {
  const j = sanitizeJudgement({ stage: '2', basis: '연석', road: '통행 어려워 보임', note: '연석 위까지 물이 참' }, true)!;
  assert.equal(j.stage, 2); assert.equal(j.stageLabel, '2단계 · 연석 높이까지'); assert.equal(j.water, '보임'); assert.equal(j.compared, true);
  assert.equal(sanitizeJudgement({ stage: '0', basis: '차선·노면 표시', road: '통행 가능해 보임', note: '' })!.water, '안 보임');
  assert.equal(sanitizeJudgement({ stage: '위험', basis: '연석', road: '통행 가능해 보임', note: '' }), null);
  assert.equal(sanitizeJudgement({ stage: '1', basis: '연석', road: '통행 가능해 보임', note: 'x'.repeat(100) })!.note.length, 40);
  // 기준 물체 없이 깊이를 말하면 근거가 없으므로 판단 어려움으로 낮춘다
  const nobasis = sanitizeJudgement({ stage: '3', basis: '기준 물체 없음', road: '판단 어려움', note: '' })!;
  assert.equal(nobasis.stage, null); assert.equal(nobasis.water, '판단 어려움');
  // 깊이 기준이 없어도 물이 보이면 "물 보임"을 잃지 않는다
  const seen = sanitizeJudgement({ water: '보임', stage: '판단 어려움', basis: '기준 물체 없음', road: '통행 어려워 보임', note: '도로 전체가 물에 잠김' })!;
  assert.equal(seen.water, '보임'); assert.equal(seen.stageLabel, '물 보임 · 깊이 판단 어려움');
  // 단계가 0이면 물 여부는 단계와 맞춘다
  assert.equal(sanitizeJudgement({ water: '보임', stage: '0', basis: '차선·노면 표시', road: '통행 가능해 보임', note: '' })!.water, '안 보임');
});

test('baseline (dry-day) frame: saved per camera, demo cannot overwrite, operator can', () => {
  const dir = mkdtempSync(join(tmpdir(), 'base-')), saved = process.env.CCTV_BASELINE_DIR; process.env.CCTV_BASELINE_DIR = dir;
  try {
    const id = 'abcdef0123456789', img = Buffer.from('jpeg-one').toString('base64');
    assert.equal(readBaseline(id), null);
    assert.equal(saveBaseline(id, img, false), 'saved');
    assert.equal(saveBaseline(id, Buffer.from('other').toString('base64'), false), 'exists');
    assert.equal(Buffer.from(readBaseline(id)!.base64, 'base64').toString(), 'jpeg-one');
    assert.equal(saveBaseline(id, Buffer.from('two').toString('base64'), true), 'saved');
    assert.equal(Buffer.from(readBaseline(id)!.base64, 'base64').toString(), 'two');
    assert.equal(saveBaseline('../../etc', img, true), 'unavailable');
  } finally { if (saved !== undefined) process.env.CCTV_BASELINE_DIR = saved; else delete process.env.CCTV_BASELINE_DIR; rmSync(dir, { recursive: true, force: true }); }
});

test('shelter context card: river, rain, alert places and reports set the tone; reasons name the evidence', () => {
  const now = Date.parse('2026-11-20T03:00:00Z'), at = new Date(now - 30 * 60_000).toISOString(), p = { lat: 34.88211, lng: 128.61861 };
  const calm = buildShelterContext(p, { river: { ok: true, stationName: 'A', waterLevel: 0.8, status: '안전', basinMatched: true, observedAt: at }, rain: { ok: true, currentRainfall: 2, expectedRainfall1h: 3, observedAt: at }, now });
  assert.equal(calm.tone, '평소'); assert.equal(calm.line, '주변 위험 신호 없음');
  assert.equal(buildShelterContext(p, { now }).tone, '자료 부족');
  const rain = buildShelterContext(p, { rain: { ok: true, currentRainfall: 10, expectedRainfall1h: 35, observedAt: at }, now });
  assert.equal(rain.tone, '주의'); assert.match(rain.line, /시간당 35mm 예보/);
  const otherBasin = buildShelterContext(p, { river: { ok: true, stationName: 'B', waterLevel: 3, status: '경계', basinMatched: false, observedAt: at }, now });
  assert.equal(otherBasin.tone, '주의', 'a gauge in another basin only raises caution');
  const near = buildShelterContext(p, { alerts: [{ id: 'a', issuedAt: at, text: 'x', places: [{ name: '고현천 하상도로', action: '통제·금지', lat: 34.8835, lng: 128.6220 }] }], river: { ok: true, waterLevel: 3, status: '경계', basinMatched: true, observedAt: at }, now });
  assert.equal(near.tone, '위험'); assert.equal(near.alertPlaces[0].name, '고현천 하상도로'); assert.ok(near.alertPlaces[0].distanceKm <= 0.5);
  const old = buildShelterContext(p, { alerts: [{ id: 'a', issuedAt: new Date(now - 13 * 3600_000).toISOString(), text: 'x', places: [{ name: 'X', action: '통제', lat: p.lat, lng: p.lng }] }], now });
  assert.equal(old.alertPlaces.length, 0, 'alerts older than 12 hours are ignored');
  const reports = buildShelterContext(p, { hazards: [{ lat: 34.8825, lng: 128.6190 }, { lat: 34.8830, lng: 128.6195 }, { lat: 34.95, lng: 128.7 }], rain: { ok: true, currentRainfall: 1, observedAt: at }, now });
  assert.equal(reports.reports.count, 2); assert.equal(reports.tone, '주의');
  const rise = buildShelterContext(p, { river: { ok: true, waterLevel: 1.5, status: '안전', basinMatched: true, observedAt: at }, riverChange10m: 0.35, now });
  assert.equal(rise.tone, '주의'); assert.match(rise.line, /10~30분 \+0\.35m/);
  // 11-24 점검: 오래된 관측·먼 관측소·단순 '주의' 장소는 단계를 올리지 않는다.
  assert.equal(buildShelterContext(p, { river: { ok: true, waterLevel: 3, status: '경계', basinMatched: true, observedAt: new Date(now - 3 * 3600_000).toISOString() }, now }).tone, '자료 부족');
  assert.equal(buildShelterContext(p, { river: { ok: true, waterLevel: 3, status: '경계', basinMatched: true, distanceKm: 25, observedAt: at }, now }).tone, '자료 부족');
  assert.equal(buildShelterContext(p, { alerts: [{ id: 'b', issuedAt: at, text: 'x', places: [{ name: 'Y', action: '주의', lat: p.lat, lng: p.lng }] }], rain: { ok: true, currentRainfall: 0, observedAt: at }, now }).tone, '평소');
});

test('river trend: change over the last 10-30 minutes per station', () => {
  const t = new RiverTrend(), base = Date.parse('2026-11-20T03:00:00Z'), iso = (m: number) => new Date(base + m * 60_000).toISOString();
  assert.equal(t.change10m('s1', iso(0), 1.0), null);
  assert.equal(t.change10m('s1', iso(10), 1.25), 0.25);
  assert.equal(t.change10m('s1', iso(10), 1.25), 0.25, 'same observation twice does not double count');
  assert.equal(t.change10m('s2', iso(10), 2), null);
});

test('Geoje demo cards show a mix of tones with labelled synthetic evidence', () => {
  const cards = geojeShelterContexts(Date.parse('2026-11-20T03:00:00Z'));
  assert.equal(cards.length, 4);
  assert.equal(cards[0].context.tone, '위험');
  assert.ok(cards.some(c => c.context.tone === '주의'));
  assert.ok(cards.some(c => c.context.tone !== '위험'));
  assert.match(GEOJE_CONTEXT_DEMO_NOTE, /가상/);
});

test('without ANTHROPIC_API_KEY there is no AI judgement (person checks the video)', async () => {
  const saved = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try { assert.equal(await judgeCctvFrame('A'.repeat(4000), '[국도14] 거제 고현3교'), null); }
  finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});
