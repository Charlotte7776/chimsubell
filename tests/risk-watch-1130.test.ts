// 11-30 앱을 닫아도 위험 알림: 서버 /api/risk-watch 는 시민 앱 신호등(combinedLight)과 같은 규칙이어야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {watchLevel, watchPoint} from '../src/domain/riskWatch';
import {combinedLight} from '../src/components/AlertCheckCard';

const risk = (level: string) => ({level, score: null, factors: []} as never);
const levels = ['낮음', '주의', '경계', '위험', '판단 보류'];
const checks = [
  {state: 'none', matches: []},
  {state: 'triggered', level: '위험', matches: [], why: [], action: '', brief: '', uncertain: false},
  {state: 'triggered', level: '주의', matches: [], why: [], action: '', brief: '', uncertain: false},
] as never[];

test('watchLevel = combinedLight for every level × alert state', () => {
  for (const l of levels) for (const c of checks) assert.equal(watchLevel(risk(l), c), combinedLight(risk(l), c), `${l}/${JSON.stringify(c)}`);
});

test('watchPoint rounds to ~100m and rejects out-of-range input', () => {
  assert.deepEqual(watchPoint('34.88123', '128.62178'), {lat: 34.881, lng: 128.622});
  assert.equal(watchPoint('abc', '128'), null);
  assert.equal(watchPoint(40, 128), null);
});

test('server exposes /api/risk-watch with the same rule and no storage', () => {
  const s = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(s, /app\.get\('\/api\/risk-watch'/);
  assert.match(s, /watchLevel\(risk, check\)/);
  assert.match(s, /Cache-Control', 'no-store'/);
});

test('web hands the watched region to the app only in live mode', () => {
  const d = readFileSync(new URL('../src/components/DangerAlarm.tsx', import.meta.url), 'utf8');
  assert.match(d, /if\(synthetic\|\|!permissionReady\|\|!hasNativeAlarm\(\)/);
  assert.match(d, /on:preference==='on'&&permission==='granted'/);
});
