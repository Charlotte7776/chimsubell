import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ShelterAddresses, SHELTER_ADDRESS_SOURCE } from '../src/server/shelterAddresses';

// 11-23 원본 임시주거시설 명단이 주소를 비워서 보낸다 → 좌표로 주소를 채운다.
test('빈 주소만 좌표→주소로 채우고, 원본 주소는 그대로, 결과는 저장해 다시 묻지 않는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'addr-')), path = join(dir, 'a.json'); let calls = 0;
  const convert = async (lat: number) => { calls++; return lat > 35 ? null : { road: '경남 거제시 고현로 1', lot: '경남 거제시 고현동 1' }; };
  try {
    const store = new ShelterAddresses(path, convert);
    const items = [{ id: 'a', lat: 34.88, lng: 128.62, address: '' }, { id: 'b', lat: 34.88, lng: 128.62, address: '원본 주소' }, { id: 'c', lat: 36, lng: 128, address: '' }];
    const out = await store.attach(items);
    assert.equal(out[0].address, '경남 거제시 고현로 1'); assert.equal(out[0].addressSource, SHELTER_ADDRESS_SOURCE);
    assert.equal(out[1].address, '원본 주소'); assert.equal(out[1].addressSource, undefined);
    assert.equal(out[2].address, '', '못 찾으면 비워 둔다');
    assert.equal(calls, 2, '원본 주소가 있는 시설은 묻지 않는다');
    const again = await new ShelterAddresses(path, convert).attach(items);
    assert.equal(again[0].address, '경남 거제시 고현로 1'); assert.equal(calls, 2, '저장된 결과(못 찾음 포함)를 다시 쓴다');
    assert.match(readFileSync(path, 'utf8'), /"version":1/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('변환이 실패하면 저장하지 않고 다음에 다시 묻는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'addr-')), path = join(dir, 'a.json'); let calls = 0;
  try {
    const store = new ShelterAddresses(path, async () => { calls++; throw new Error('down'); });
    const items = [{ id: 'a', lat: 34.88, lng: 128.62, address: '' }];
    assert.equal((await store.attach(items))[0].address, '');
    await store.attach(items); assert.equal(calls, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
