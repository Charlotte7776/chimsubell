import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedCache, addressKey } from '../src/server/sharedCache';
import { RequestWindow } from '../src/server/limits';

test('같은 키는 유효 시간 동안 한 번만 부른다', async () => {
  let now = 0, calls = 0;
  const c = new SharedCache<number>(1000, 10, () => now);
  const load = async () => ++calls;
  assert.equal(await c.get('a', load), 1);
  assert.equal(await c.get('a', load), 1);
  now = 999; assert.equal(await c.get('a', load), 1);
  now = 1000; assert.equal(await c.get('a', load), 2, '유효 시간이 지나면 다시 부른다');
  assert.equal(calls, 2);
});

test('동시에 들어온 같은 요청은 한 번만 부른다', async () => {
  let calls = 0;
  const c = new SharedCache<number>(1000, 10);
  const load = () => new Promise<number>(r => setTimeout(() => r(++calls), 20));
  const got = await Promise.all([c.get('g', load), c.get('g', load), c.get('g', load)]);
  assert.deepEqual(got, [1, 1, 1]); assert.equal(calls, 1);
});

test('실패는 담지 않아 다음 요청이 다시 시도한다', async () => {
  let calls = 0;
  const c = new SharedCache<number>(1000, 10);
  await assert.rejects(c.get('x', async () => { calls++; throw new Error('기관 오류'); }));
  assert.equal(await c.get('x', async () => ++calls), 2);
});

test('담는 개수 상한을 넘으면 가장 오래된 것부터 버린다', async () => {
  const c = new SharedCache<string>(1000, 2);
  await c.get('1', async () => 'a'); await c.get('2', async () => 'b'); await c.get('3', async () => 'c');
  assert.equal(c.size, 2);
  let reloaded = false; await c.get('1', async () => { reloaded = true; return 'a'; });
  assert.ok(reloaded);
});

test('주소 묶음은 약 100m 단위, 다른 동네는 다른 키', () => {
  assert.equal(addressKey(34.88061, 128.62112), addressKey(34.88089, 128.62139));
  assert.notEqual(addressKey(34.8806, 128.6211), addressKey(34.8826, 128.6211));
});

test('접속 주소 기억 상한은 설정값을 따른다', () => {
  const small = new RequestWindow(2), now = 0;
  assert.ok(small.allow('a', 5, now)); assert.ok(small.allow('b', 5, now));
  assert.equal(small.allow('c', 5, now), false, '상한이 차면 새 주소는 거절');
  const big = new RequestWindow(50_000);
  for (let i = 0; i < 6000; i++) assert.ok(big.allow(`ip${i}`, 5, now), '운영 상한은 5,000을 넘어도 받음');
});
