import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { OperationsStore } from '../src/server/operationsStore';
import { createOperationsRouter } from '../src/server/operationsRouter';
import { selectRoute } from '../src/domain/routing';
import type { RouteCandidate } from '../src/types';

// Disposable, loopback-only fixtures. No real reports, keys or upstream calls.
async function isolated(fn: (f: {
  base: string; token: string; store: OperationsStore; path: string;
  now: number; setClock: (at: number) => void;
}) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'rainpath-activation-'));
  const path = join(directory, 'operations.json');
  const token = randomBytes(32).toString('hex'), now = Date.now();
  let clock = now;
  const store = new OperationsStore(path, () => clock);
  const app = express(); app.use(express.json({ limit: '100kb' }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api', createOperationsRouter(store, { publicOrigin: base, operatorToken: token }));
  try { await fn({ base, token, store, path, now, setClock: at => { clock = at; } }); }
  finally {
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
    await rm(directory, { recursive: true, force: true });
  }
}

test('activation: HTTP receipt stays private, reviewed summary alters routing, and expiry removes it without a write', () => isolated(async f => {
  const headers = { Origin: f.base, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' };
  const observedAt = new Date(f.now - 60000).toISOString();
  const raw = '격리 시험 비공개 원문: 실재하는 침수나 시민 제보가 아닙니다';
  const accepted = await fetch(f.base + '/api/reports', { method: 'POST', headers,
    body: JSON.stringify({ type: '침수', lat: 34.88, lng: 128.62, observedAt, description: raw, consent: true, requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex') }) });
  assert.equal(accepted.status, 201);
  const receipt = await accepted.json(); assert.equal(receipt.state, 'pending');
  const publicSnapshot = () => fetch(f.base + '/api/community?lat=34.88&lng=128.62').then(r => r.json());
  assert.equal((await publicSnapshot()).hazards.length, 0);
  const privateResponse = await fetch(f.base + '/api/operator', { headers: { Authorization: 'Bearer ' + f.token } });
  assert.equal(privateResponse.status, 200); assert.equal(privateResponse.headers.get('cache-control'), 'no-store');
  assert.equal((await privateResponse.json()).reports[0].description, raw);
  const direct: RouteCandidate = { id: 'direct', distanceKm: 1, durationMinutes: 2,
    path: [{ lat: 34.88, lng: 128.618 }, { lat: 34.88, lng: 128.622 }],
    roadNames: [], guides: [], hazardIds: [], reasons: [], status: 'candidate' };
  const detour = { ...direct, id: 'detour', durationMinutes: 4,
    path: [{ lat: 34.885, lng: 128.618 }, { lat: 34.885, lng: 128.622 }] };
  const options = () => ({ trafficOk: true, trafficAt: new Date(f.now).toISOString(), severeRain: false, now: f.now });
  assert.equal(selectRoute([direct, detour], (await publicSnapshot()).hazards, options()).selectedId, 'direct');
  const approval = { state: 'approved', summary: '격리 시험용 위험 지점', source: '격리 자동시험 검토 근거' };
  const approved = await fetch(f.base + '/api/operator/reports/' + receipt.id, { method: 'POST',
    headers: { ...headers, Authorization: 'Bearer ' + f.token }, body: JSON.stringify(approval) });
  assert.equal(approved.status, 200);
  const published = await publicSnapshot(); assert.equal(published.hazards.length, 1);
  assert.equal(published.hazards[0].name, approval.summary);
  assert.ok(!JSON.stringify(published).includes(raw)); assert.ok(!JSON.stringify(published).includes(f.token));
  assert.equal(selectRoute([direct, detour], published.hazards, options()).selectedId, 'detour');
  const diskBefore = await readFile(f.path, 'utf8');
  f.setClock(Date.parse(receipt.expiresAt));
  assert.equal((await publicSnapshot()).hazards.length, 0);
  assert.equal(await readFile(f.path, 'utf8'), diskBefore);
  const reloaded = new OperationsStore(f.path, () => Date.parse(receipt.expiresAt));
  assert.equal((await reloaded.operatorSnapshot()).reports.length, 1);
  assert.equal((await reloaded.publicSnapshot()).hazards.length, 0);
  const expiredApproval = await fetch(f.base + '/api/operator/reports/' + receipt.id, { method: 'POST',
    headers: { ...headers, Authorization: 'Bearer ' + f.token }, body: JSON.stringify(approval) });
  assert.equal(expiredApproval.status, 400);
}));

test('activation: public clients cannot grant themselves review privileges or read private reports', () => isolated(async f => {
  const headers = { Origin: f.base, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' };
  const response = await fetch(f.base + '/api/reports', { method: 'POST', headers, body: JSON.stringify({
    type: '통제', lat: 34.88, lng: 128.62, observedAt: new Date(f.now - 1000).toISOString(),
    description: '격리 시험 권한 주입 시도', consent: true, requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex'),
    state: 'approved', reviewedAt: new Date(f.now - 1000).toISOString(), summary: '주입한 승인 요약', role: 'operator'
  }) });
  assert.equal(response.status, 201); const receipt = await response.json(); assert.equal(receipt.state, 'pending');
  assert.equal((await fetch(f.base + '/api/operator')).status, 401);
  assert.equal((await fetch(f.base + '/api/operator', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  const before = await readFile(f.path, 'utf8');
  for (const path of ['/reports/' + receipt.id, '/facilities', '/controls', '/controls/test/withdraw']) {
    const denied = await fetch(f.base + '/api/operator' + path, { method: 'POST', headers, body: '{}' });
    assert.equal(denied.status, 401);
  }
  const crossOrigin = await fetch(f.base + '/api/operator/reports/' + receipt.id, { method: 'POST',
    headers: { ...headers, Origin: 'https://not-rainpath.example', Authorization: 'Bearer ' + f.token }, body: '{}' });
  assert.equal(crossOrigin.status, 403); assert.equal(await readFile(f.path, 'utf8'), before);
  assert.equal((await f.store.publicSnapshot()).hazards.length, 0);
}));

test('activation: approval withdrawal removes map hazards and restores route selection across store reload', () => isolated(async f => {
  const headers = { Origin: f.base, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' };
  const response = await fetch(f.base + '/api/reports', { method: 'POST', headers, body: JSON.stringify({
    type: '침수', lat: 34.88, lng: 128.62, description: '격리 시험용 철회 대상 제보',
    observedAt: new Date(f.now - 1000).toISOString(), consent: true, requestId:randomBytes(16).toString('hex'),receiptToken:randomBytes(32).toString('hex')
  }) });
  assert.equal(response.status, 201); const receipt = await response.json();
  const review = async (state: string) => fetch(f.base + '/api/operator/reports/' + receipt.id, { method: 'POST',
    headers: { ...headers, Authorization: 'Bearer ' + f.token },
    body: JSON.stringify({ state, summary: '격리 시험용 공개 요약', source: '격리 시험 전용 검토 근거' }) });
  assert.equal((await review('approved')).status, 200);
  assert.equal((await f.store.publicSnapshot()).hazards.length, 1);
  assert.equal((await review('withdrawn')).status, 200);
  const reloaded = new OperationsStore(f.path, () => f.now);
  assert.equal((await reloaded.publicSnapshot()).hazards.length, 0);
  assert.equal((await reloaded.operatorSnapshot()).reports[0].state, 'withdrawn');
  assert.equal((await review('approved')).status, 400);
}));
