import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RiverProvider } from '../src/server/riverProvider';

// 12-14 운영 관측: 새 10분 자료가 올라오는 첫 1~2분은 독봉교 같은 관측소 wl이 '-'로 와서 거제가 "수위 미수신"이 됐다.
const location = { lat:34.8806, lng:128.6211 };
const station = { wlobscd:'2503635', obsnm:'거제시(독봉교)', lat:'34-53-02', lon:'128-37-14', attwl:'2', wrnwl:'2.4', almwl:'2.7', srswl:'3.07', addr:'경상남도 거제시', rvnm:'고현천' };
const at = (hhmm: string) => Date.parse(`2026-12-14T${hhmm}:00+09:00`);
function setup() {
  let clock = at('09:45'); let rows: any[] = [{ wlobscd:'2503635', ymdhm:'202612140940', wl:'1.38' }];
  const provider = new RiverProvider(async url => ({ content: url.pathname.endsWith('info.json') ? [station] : rows }), () => 'UNIT-TEST-KEY', [], () => clock);
  return { provider, set: (time: string, next: any[]) => { clock = at(time); rows = next; } };
}

test('new slot with "-" keeps the previous value with its own observation time', async () => {
  const { provider, set } = setup();
  assert.equal((await provider.fetch(location)).waterLevel, 1.38);
  set('09:53', [{ wlobscd:'2503635', ymdhm:'202612140950', wl:'-' }]);
  const held = await provider.fetch(location);
  assert.equal(held.waterLevel, 1.38);
  assert.equal(held.observedAt, '2026-12-14T09:40:00+09:00');
});

test('the new value replaces the held one as soon as it arrives', async () => {
  const { provider, set } = setup();
  await provider.fetch(location);
  set('09:56', [{ wlobscd:'2503635', ymdhm:'202612140950', wl:'1.41' }]);
  const next = await provider.fetch(location);
  assert.equal(next.waterLevel, 1.41);
  assert.equal(next.observedAt, '2026-12-14T09:50:00+09:00');
});

test('a held value older than 20 minutes is not used (gauge fault stays 미수신)', async () => {
  const { provider, set } = setup();
  await provider.fetch(location);
  set('10:03', [{ wlobscd:'2503635', ymdhm:'202612141000', wl:'-' }]);
  await assert.rejects(provider.fetch(location), /유효하지 않습니다/);
});

test('without any earlier value a "-" row still fails as before', async () => {
  const { provider, set } = setup();
  set('09:53', [{ wlobscd:'2503635', ymdhm:'202612140950', wl:'-' }]);
  await assert.rejects(provider.fetch(location), /유효하지 않습니다/);
});
