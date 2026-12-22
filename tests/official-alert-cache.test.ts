import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALERT_POLICY, OfficialAlerts, nextKstQuotaReset, type AlertSnapshotStore } from '../src/server/officialAlerts';
import { queryRegion } from '../src/domain/nationalRegions';

const region = queryRegion('4831000000')!;
const success = (body: unknown[] = []) => new Response(JSON.stringify({ header: { resultCode: '00' }, totalCount: body.length, body }));
const quota = () => new Response(JSON.stringify({ header: { resultCode: '22' } }));
const message = (sn: number, crt: string) => ({ SN: sn, CRT_DT: crt, MSG_CN: '합성 시험 문자', RCPTN_RGN_NM: '경상남도 거제시', EMRG_STEP_NM: '안전안내', DST_SE_NM: '호우' });

test('official alerts share a fifteen-minute cache without spending provider budget', async () => {
  const start = Date.parse('2026-11-10T03:00:00Z');
  let now = start, calls = 0, reservations = 0;
  assert.ok(region);
  const alerts = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now,
    reserve: async () => { reservations++; }, fetcher: async () => { calls++; return success(); } });
  await Promise.all([alerts.read(region), alerts.readAll()]);
  assert.equal(calls, 1, 'regional and nationwide reads must share the request');
  for (const age of [60_001, 300_001, ALERT_POLICY.cacheMs]) {
    now = start + age;
    const r = await alerts.read(region); await alerts.readAll();
    assert.equal(r.state, 'received', `a cached read is still current at ${age}ms`);
    assert.equal(calls, 1, `cache must prevent another provider request at ${age}ms`);
    assert.equal(reservations, 1, 'cached reads must not consume provider budget');
  }
  now = start + ALERT_POLICY.cacheMs + 1;
  await Promise.all([alerts.read(region), alerts.readAll()]);
  assert.equal(calls, 2); assert.equal(reservations, 2);
});

test('a daily quota error stops provider calls until 00:05 KST and other failures hold five minutes', async () => {
  const start = Date.parse('2026-11-10T07:10:00Z'); // 16:10 KST
  assert.equal(new Date(nextKstQuotaReset(start)).toISOString(), '2026-11-10T15:05:00.000Z');
  let now = start, calls = 0;
  const alerts = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now,
    fetcher: async () => { calls++; return calls === 1 ? quota() : success(); } });
  assert.equal((await alerts.read(region)).code, 'ALERT_API_RESULT_22');
  for (const t of [start + 3_600_000, nextKstQuotaReset(start) - 1]) {
    now = t;
    assert.equal((await alerts.readAll()).code, 'ALERT_API_RESULT_22');
    assert.equal(calls, 1, 'no provider call may be made before the quota resets');
  }
  now = nextKstQuotaReset(start);
  assert.equal((await alerts.read(region)).state, 'received');
  assert.equal(calls, 2);

  now = start; calls = 0;
  const http = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now,
    fetcher: async () => { calls++; return calls === 1 ? new Response('busy', { status: 503 }) : success(); } });
  assert.equal((await http.read(region)).code, 'ALERT_HTTP_503');
  now = start + ALERT_POLICY.failureHoldMs - 1;
  await http.read(region); assert.equal(calls, 1);
  now = start + ALERT_POLICY.failureHoldMs;
  assert.equal((await http.read(region)).state, 'received'); assert.equal(calls, 2);
});

test('the last good snapshot survives restarts and is shown as stale during failures', async () => {
  const start = Date.parse('2026-11-10T00:00:00Z');
  let now = start, saved: any, mode: 'ok' | 'quota' = 'ok';
  const store: AlertSnapshotStore = { load: () => saved, save: s => { saved = JSON.parse(JSON.stringify(s)); } };
  const fetcher = async () => mode === 'ok' ? success([message(1, '2026-11-10 08:30:00')]) : quota();
  const first = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now, store, fetcher });
  const ok = await first.read(region);
  assert.equal(ok.state, 'received'); assert.equal(ok.items.length, 1); assert.ok(saved, 'a successful read must be saved');

  mode = 'quota'; now = start + ALERT_POLICY.cacheMs + 1;
  const restarted = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now, store, fetcher });
  const regional = await restarted.read(region), all = await restarted.readAll();
  for (const r of [regional, all]) {
    assert.equal(r.state, 'stale', 'a failure with a saved snapshot is shown as stale, not as an empty error');
    assert.equal(r.code, 'ALERT_API_RESULT_22');
    assert.equal(r.items.length, 1);
    assert.match(r.message, /최근 정상 수신/);
  }

  const empty = new OfficialAlerts({ key: () => 'TEST_ONLY', clock: () => now, fetcher: async () => quota(),
    store: { load: () => { throw Error('no file'); }, save: () => {} } });
  assert.equal((await empty.read(region)).state, 'error', 'without any snapshot the failure stays visible');
});
