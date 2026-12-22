// 12-07 담당자 단계 올리기(올리기만·3시간·다시 확인하면 연장·누가/언제/왜 기록). 자료는 모두 시험용 합성 값.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { OperationsStore } from '../src/server/operationsStore';
import { createOperationsRouter } from '../src/server/operationsRouter';
import { canRaise, displayLevel, overrideLine, overrideRaises, raiseChoices, LEVEL_OVERRIDE_HOURS } from '../src/domain/levelOverride';

const now = Date.parse('2026-12-07T06:00:00Z'), iso = (o = 0) => new Date(now + o).toISOString(), H = 3600000;
const body = { lat: 34.88, lng: 128.62, region: '시험 지역', level: '위험', ruleLevel: '판단 보류', aiLevel: '위험', actor: '시험 담당', reason: "AI '위험' · 현장 확인" };

async function withStore(fn: (store: OperationsStore, path: string, setClock: (t: number) => void) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'rainpath-override-')); let clock = now; const path = join(dir, 'state.json');
  try { await fn(new OperationsStore(path, () => clock), path, t => { clock = t; }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('올리기만: 규칙보다 높은 단계만 고를 수 있고, 판단 보류면 주의·경계·위험 모두', () => {
  assert.deepEqual(raiseChoices('판단 보류'), ['주의', '경계', '위험']);
  assert.deepEqual(raiseChoices('경계'), ['위험']);
  assert.deepEqual(raiseChoices('위험'), []);
  assert.equal(canRaise('경계', '주의'), false); assert.equal(canRaise('경계', '경계'), false); assert.equal(canRaise('주의', '위험'), true);
  assert.equal(canRaise('판단 보류', '낮음'), false, '낮음으로 올리는 것은 없다');
});

test('시민 화면 단계: 담당자 단계가 높을 때만 앞서고, 낮거나 끝났으면 무시', () => {
  const o = { level: '위험' as const, confirmedAt: iso(), expiresAt: iso(3 * H) };
  assert.equal(displayLevel('판단 보류', o, now), '위험');
  assert.equal(displayLevel('위험', { ...o, level: '경계' }, now), '위험', '자동 단계가 더 높으면 그대로');
  assert.equal(displayLevel('주의', o, now + 3 * H), '주의', '3시간 지나면 끝');
  assert.equal(overrideRaises('경계', o, now), true); assert.equal(overrideRaises('위험', o, now), false);
  assert.match(overrideLine(o), /^담당자 확인: 위험 · .+까지$/);
});

test('저장: 3시간 뒤 끝나고, 같은 자리 다시 확인하면 3시간 새로·기록 이어 쓰기, 이름·사유는 공개 안 함', () => withStore(async (store, _p, setClock) => {
  assert.equal(LEVEL_OVERRIDE_HOURS, 3);
  const { item: a } = await store.saveLevelOverride(body);
  assert.equal(a.expiresAt, iso(3 * H)); assert.equal(a.actor, '시험 담당'); assert.equal(a.history[0].action, 'raise');
  const pub = await store.publicSnapshot({ lat: 34.881, lng: 128.621 });
  assert.deepEqual(pub.levelOverride, { level: '위험', confirmedAt: iso(), expiresAt: iso(3 * H) });
  assert.doesNotMatch(JSON.stringify(pub), /시험 담당|현장 확인/, '이름·사유는 시민 응답에 없음');
  assert.equal((await store.publicSnapshot({ lat: 35.2, lng: 129.1 })).levelOverride, undefined, '반경 밖');
  setClock(now + H);
  await assert.rejects(store.saveLevelOverride({ ...body, lat: 34.8801, actor: '다른 담당' }), /이미 올려 두었습니다/, '본 기록 없이 같은 자리 새로 올리기는 거절(동시 저장 덮어쓰기 방지)');
  const { item: b } = await store.saveLevelOverride({ ...body, lat: 34.8801, actor: '다른 담당', id: a.id, confirmedAt: a.confirmedAt });
  assert.equal(b.id, a.id); assert.equal(b.expiresAt, iso(4 * H)); assert.deepEqual(b.history.map(h => [h.action, h.actor]), [['raise', '시험 담당'], ['reconfirm', '다른 담당']]);
  setClock(now + 4 * H); assert.equal((await store.publicSnapshot({ lat: 34.88, lng: 128.62 })).levelOverride, undefined, '저절로 끝');
}));

test('막는 것: 규칙보다 낮거나 같은 단계, 올려 둔 단계보다 낮게 다시 확인, 이름·사유 없음, 연락처', () => withStore(async store => {
  await assert.rejects(store.saveLevelOverride({ ...body, ruleLevel: '경계', level: '주의' }), /높은 단계로만/);
  await assert.rejects(store.saveLevelOverride({ ...body, ruleLevel: '위험', level: '위험' }), /높은 단계로만/);
  await assert.rejects(store.saveLevelOverride({ ...body, actor: '' }), /문자 길이/);
  await assert.rejects(store.saveLevelOverride({ ...body, reason: '010-1234-5678 연락' }), /연락처/);
  const { item: x } = await store.saveLevelOverride(body);
  await assert.rejects(store.saveLevelOverride({ ...body, level: '경계', id: x.id, confirmedAt: x.confirmedAt }), /낮출 수 없습니다/);
}));

test('해제: 규칙 단계로 돌아가고 기록은 남는다. 재시작해도 읽히고, 예전 파일(overrides 없음)도 읽힌다', () => withStore(async (store, path) => {
  const { item } = await store.saveLevelOverride(body);
  const { item: released } = await store.releaseLevelOverride(item.id, { actor: '시험 담당', confirmedAt: item.confirmedAt });
  assert.ok(released.releasedAt); assert.equal(released.history.at(-1)?.action, 'release');
  assert.equal((await store.publicSnapshot({ lat: 34.88, lng: 128.62 })).levelOverride, undefined);
  await assert.rejects(store.releaseLevelOverride(item.id, { actor: '시험 담당', confirmedAt: item.confirmedAt }), /이미 끝났습니다/);
  const reopened = new OperationsStore(path, () => now);
  assert.equal((await reopened.operatorSnapshot()).overrides.length, 1);
  const raw = JSON.parse(await readFile(path, 'utf8')); delete raw.overrides; await writeFile(path, JSON.stringify(raw));
  assert.equal((await reopened.publicSnapshot({ lat: 34.88, lng: 128.62 })).levelOverride, undefined);
}));

test('유지 시간은 담당자가 정한다: 30분~24시간, 다시 확인하면 새로 고른 시간만큼', () => withStore(async (store, path, setClock) => {
  const { item: a } = await store.saveLevelOverride({ ...body, durationMin: 90 });
  assert.equal(a.expiresAt, iso(90 * 60000)); assert.equal(a.durationMin, 90);
  setClock(now + 30 * 60000);
  const { item: b } = await store.saveLevelOverride({ ...body, durationMin: 12 * 60, id: a.id, confirmedAt: a.confirmedAt });
  assert.equal(b.expiresAt, iso(30 * 60000 + 12 * H)); assert.deepEqual(b.history.map(h => h.durationMin), [90, 720]);
  for (const bad of [10, 29, 24 * 60 + 1, 90.5, '60']) await assert.rejects(store.saveLevelOverride({ ...body, durationMin: bad }), /30분~24시간/);
  assert.equal((await store.saveLevelOverride({ ...body, lat: 35.5, lng: 129.3 })).item.expiresAt, iso(30 * 60000 + 3 * H), '안 고르면 3시간');
  // 시간을 정하기 전 기록(durationMin 없음, 3시간)도 그대로 읽힌다
  const raw = JSON.parse(await readFile(path, 'utf8')); const old = raw.overrides.find((o: any) => o.lat === 35.5); delete old.durationMin; await writeFile(path, JSON.stringify(raw));
  assert.equal((await new OperationsStore(path, () => now + 30 * 60000).operatorSnapshot()).overrides.length, 2);
}));

test('Codex 점검(12-07): 다시 확인은 본 기록을 원래 중심으로 잇고, 그 사이 바뀌었으면 다시 확인·해제 모두 거절', () => withStore(async (store, _p, setClock) => {
  const { item: a } = await store.saveLevelOverride({ ...body, level: '주의' });
  setClock(now + 10 * 60000);
  // 1km 떨어진 곳에서 화면에 보이는 기록을 '다시 확인' → 새 기록이 아니라 같은 기록, 중심은 그대로
  const { item: b } = await store.saveLevelOverride({ ...body, level: '주의', lat: 34.889, id: a.id, confirmedAt: a.confirmedAt });
  assert.equal(b.id, a.id); assert.equal(b.lat, a.lat); assert.equal((await store.operatorSnapshot()).overrides.length, 1);
  assert.deepEqual(b.history.map(h => h.action), ['raise', 'reconfirm']);
  // 담당자 B가 그 사이 '위험'으로 올림 → A가 예전 화면으로 해제·다시 확인하면 거절(최신 '위험'이 지워지지 않음)
  setClock(now + 20 * 60000);
  const { item: c } = await store.saveLevelOverride({ ...body, level: '위험', id: b.id, confirmedAt: b.confirmedAt, actor: '담당자 B' });
  await assert.rejects(store.releaseLevelOverride(a.id, { actor: '담당자 A', confirmedAt: b.confirmedAt }), /방금 이 단계를 바꿨습니다/);
  await assert.rejects(store.saveLevelOverride({ ...body, level: '위험', id: a.id, confirmedAt: b.confirmedAt }), /방금 이 단계를 바꿨습니다/);
  await assert.rejects(store.releaseLevelOverride(a.id, { actor: '담당자 A' }), /방금 이 단계를 바꿨습니다/, '확인 시각 없이도 거절');
  assert.equal((await store.publicSnapshot({ lat: 34.88, lng: 128.62 })).levelOverride?.level, '위험');
  const { item: d } = await store.releaseLevelOverride(a.id, { actor: '담당자 A', confirmedAt: c.confirmedAt });
  assert.equal(d.history.at(-1)?.actor, '담당자 A');
  await assert.rejects(store.saveLevelOverride({ ...body, id: 'override:' + 'f'.repeat(24), confirmedAt: c.confirmedAt }), /찾을 수 없거나 이미 끝났습니다/);
}));

test('Codex 점검(12-07): 해제는 해제하는 사람 이름을 받고(이전 이름 대체 없음), 분은 1분 단위로 입력', () => {
  const src = readFileSync(resolve('src/control/LevelRaisePanel.tsx'), 'utf8');
  assert.doesNotMatch(src, /actor\.trim\(\) \|\| active\.actor/);
  assert.match(src, /해제하는 담당자 이름을 적어 주세요/);
  assert.match(src, /max=\{59\} step=\{1\}/);
  assert.match(src, /epoch\.current !== asked/); assert.match(src, /epoch\.current\+\+; setBusy\(false\)/);
  assert.match(src, /id: active\.id, confirmedAt: active\.confirmedAt/);
});

test('HTTP: 운영자 키 없이는 401, 키가 있으면 저장되고 /api/community 에 나타난다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rainpath-override-http-')); const token = randomBytes(32).toString('hex');
  const store = new OperationsStore(join(dir, 'ops.json'));
  const app = express(); app.use(express.json({ limit: '100kb' }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  app.use('/api', createOperationsRouter(store, { publicOrigin: base, operatorToken: token }));
  try {
    const headers = { Origin: base, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, auth = { ...headers, Authorization: 'Bearer ' + token };
    assert.equal((await fetch(base + '/api/operator/level-override', { method: 'POST', headers, body: JSON.stringify(body) })).status, 401);
    const ok = await fetch(base + '/api/operator/level-override', { method: 'POST', headers: auth, body: JSON.stringify(body) });
    assert.equal(ok.status, 200); const { item } = await ok.json();
    assert.equal((await fetch(base + '/api/community?lat=34.88&lng=128.62').then(r => r.json())).levelOverride.level, '위험');
    const cur = await fetch(base + '/api/operator/level-override?lat=34.88&lng=128.62', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json());
    assert.equal(cur.item.actor, '시험 담당', '관제에는 누가·왜가 보인다');
    assert.equal((await fetch(base + `/api/operator/level-override/${item.id}/release`, { method: 'POST', headers: auth, body: JSON.stringify({ actor: '시험 담당' }) })).status, 400, '본 기록의 확인 시각 없이는 해제 안 됨');
    assert.equal((await fetch(base + `/api/operator/level-override/${item.id}/release`, { method: 'POST', headers: auth, body: JSON.stringify({ actor: '시험 담당', confirmedAt: item.confirmedAt }) })).status, 200);
    assert.equal((await fetch(base + '/api/community?lat=34.88&lng=128.62').then(r => r.json())).levelOverride, undefined);
  } finally { server.closeAllConnections(); await new Promise<void>(d => server.close(() => d())); await rm(dir, { recursive: true, force: true }); }
});

test('화면 연결: 관제 AI 의견 카드에 올리기, 시민 홈 두 곳에 담당자 확인, 시연은 저장 안 함', () => {
  const card = readFileSync(resolve('src/control/RiskOpinionCard.tsx'), 'utf8');
  assert.match(card, /<LevelRaisePanel /);
  const panel = readFileSync(resolve('src/control/LevelRaisePanel.tsx'), 'utf8');
  assert.match(panel, /Authorization: 'Bearer '/); assert.match(panel, /시연: 저장 안 함/);
  assert.match(panel, /<TrafficLight level=\{l\} size="sm" \/>/, '단계 버튼은 시민 앱 신호등'); assert.match(panel, /<DurationPicker /);
  assert.match(card, /<TrafficLight level=\{tl\(rule\)\} \/>/); assert.match(card, /<TrafficLight level=\{o\.level\} \/>/);
  assert.match(readFileSync(resolve('src/screens/Home.tsx'), 'utf8'), /operator=\{operator\}/);
  assert.match(readFileSync(resolve('src/screens/SeniorHome.tsx'), 'utf8'), /operator=\{operator\}/);
  assert.match(readFileSync(resolve('src/components/CurrentSituation.tsx'), 'utf8'), /overrideLine\(raised\)/);
});
