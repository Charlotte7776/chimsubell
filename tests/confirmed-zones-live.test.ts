import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { OperationsStore, validateConfirmedZone } from '../src/server/operationsStore';
import { createOperationsRouter } from '../src/server/operationsRouter';
import { confirmedZoneInput, CONFIRMED_ZONE_HOURS } from '../src/domain/confirmedZones';
import { clusterSignals } from '../src/domain/signalClusters';

// 11-20 관제가 확인한 제보 묶음 → 서버 저장 → 시민 지도 "확인된 위험 구간"(3시간, 해제 가능). 합성 자료만 사용.
const now = Date.parse('2026-11-20T08:00:00Z'), iso = (o = 0) => new Date(now + o).toISOString();
const input = { clusterKey: 'cluster:citizen:a+citizen:b', lat: 34.88, lng: 128.62, radius: 220, type: '침수', place: '합성 고현교 주변', reports: 2, lastAt: iso(-10 * 60000) };

async function withStore(fn: (store: OperationsStore, path: string, setClock: (t: number) => void) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'rainpath-zones-')); let clock = now; const path = join(dir, 'state.json');
  try { await fn(new OperationsStore(path, () => clock), path, t => { clock = t; }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('confirmed cluster is published to every citizen map for 3 hours, then disappears', () => withStore(async (store, _path, setClock) => {
  assert.equal(CONFIRMED_ZONE_HOURS, 3);
  const saved = await store.saveConfirmedZone(input);
  const zone = (await store.publicSnapshot({ lat: 34.881, lng: 128.621 })).hazards.find(z => z.id === saved.id)!;
  assert.equal(zone.name, '확인된 위험 구간'); assert.equal(zone.description, '합성 고현교 주변 · 제보 2건');
  assert.match(zone.source ?? '', /관제 담당자 확인\(공식 경보 아님\)/); assert.doesNotMatch(zone.source ?? '', /시연/);
  assert.equal(zone.expiresAt, iso(3 * 3600000));
  assert.equal((await store.publicSnapshot({ lat: 35.2, lng: 129.1 })).hazards.length, 0, '5km 밖에는 보내지 않음');
  setClock(now + 3 * 3600000); assert.equal((await store.publicSnapshot()).hazards.length, 0);
}));

test('re-confirming the same cluster renews it; withdraw removes it at once', () => withStore(async (store, _path, setClock) => {
  const a = await store.saveConfirmedZone(input); setClock(now + 3600000);
  const b = await store.saveConfirmedZone(input); assert.equal(a.id, b.id); assert.equal(b.expiresAt, iso(4 * 3600000));
  assert.equal((await store.publicSnapshot()).hazards.length, 1);
  await store.withdrawConfirmedZone(a.id); assert.equal((await store.publicSnapshot()).hazards.length, 0);
  await assert.rejects(store.withdrawConfirmedZone(a.id), /찾을 수 없습니다/);
}));

test('zones survive restart; older state files without zones still load', () => withStore(async (store, path) => {
  await store.saveConfirmedZone(input);
  assert.equal((await new OperationsStore(path, () => now).publicSnapshot()).hazards.length, 1);
  const old = JSON.parse(await readFile(path, 'utf8')); delete old.zones; await writeFile(path, JSON.stringify(old));
  assert.equal((await new OperationsStore(path, () => now).publicSnapshot()).hazards.length, 0);
  const bad = { ...old, zones: [{ id: 'confirmed:zzz', confirmedAt: iso(), zone: { name: 'x' } }] }; await writeFile(path, JSON.stringify(bad));
  await assert.rejects(new OperationsStore(path, () => now).publicSnapshot(), /저장소/);
}));

test('invalid or private input is refused', () => {
  assert.throws(() => validateConfirmedZone({ ...input, place: '010-1234-5678 앞' }, now), /개인정보/);
  assert.throws(() => validateConfirmedZone({ ...input, lastAt: iso(-7 * 3600000) }, now), /6시간/);
  assert.throws(() => validateConfirmedZone({ ...input, radius: 5000 }, now), /반경/);
  assert.throws(() => validateConfirmedZone({ ...input, type: '산사태' }, now), /종류/);
});

test('confirmedZoneInput sends only place, count and position (no report text)', () => {
  const at = iso(-20 * 60000);
  const c = clusterSignals([
    { id: 'citizen:1', kind: 'report', at, lat: 34.88, lng: 128.62, label: '침수', text: '합성 원문 비공개 문장 하나' },
    { id: 'citizen:2', kind: 'report', at: iso(-10 * 60000), lat: 34.8805, lng: 128.6205, label: '침수', text: '합성 원문 비공개 문장 둘' },
  ], now)[0];
  const body = confirmedZoneInput(c, '고현교 주변 · 제보 2건 · 20분 사이');
  assert.equal(body.place, '고현교 주변'); assert.equal(body.reports, 2); assert.ok(!JSON.stringify(body).includes('비공개'));
  assert.doesNotThrow(() => validateConfirmedZone(body, now));
});

test('HTTP: zones need the operator token, then appear in /api/community', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rainpath-zones-http-')); const token = randomBytes(32).toString('hex');
  const store = new OperationsStore(join(dir, 'ops.json'));
  const app = express(); app.use(express.json({ limit: '100kb' }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api', createOperationsRouter(store, { publicOrigin: base, operatorToken: token }));
  try {
    const headers = { Origin: base, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' };
    const body = JSON.stringify({ ...input, lastAt: new Date(Date.now() - 60000).toISOString() });
    assert.equal((await fetch(base + '/api/operator/zones', { method: 'POST', headers, body })).status, 401);
    const ok = await fetch(base + '/api/operator/zones', { method: 'POST', headers: { ...headers, Authorization: 'Bearer ' + token }, body });
    assert.equal(ok.status, 200); const { id } = await ok.json();
    const community = await fetch(base + '/api/community?lat=34.88&lng=128.62').then(r => r.json());
    assert.ok(community.hazards.some((z: { id: string }) => z.id === id));
    assert.equal((await fetch(base + `/api/operator/zones/${id}/withdraw`, { method: 'POST', headers: { ...headers, Authorization: 'Bearer ' + token }, body: '{}' })).status, 200);
    assert.equal((await fetch(base + '/api/community?lat=34.88&lng=128.62').then(r => r.json())).hazards.length, 0);
  } finally { server.closeAllConnections(); await new Promise<void>(d => server.close(() => d())); await rm(dir, { recursive: true, force: true }); }
});
