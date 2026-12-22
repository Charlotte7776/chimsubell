import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { camerasNear, cameraClip, resetCctvForTests } from '../src/server/itsCctv';

// 11-23: ITS 영상 주소 만료 → PC에서 새 목록을 올리면 서버가 재시작 없이 1분 안에 읽어야 한다.
const list = (url: string) => JSON.stringify({ response: { data: [{ cctvname: '[국도14] 거제 고현3교', coordx: '128.617', coordy: '34.8778', cctvurl: url }] } });

test('목록 파일이 바뀌면 재시작 없이 새 주소를 쓰고, 깨진 파일이면 예전 목록을 지킨다', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cctv-')), file = join(dir, 'list.json');
  const saved = process.env.ITS_API_KEY, savedFile = process.env.CCTV_LIST_FILE, realFetch = globalThis.fetch;
  delete process.env.ITS_API_KEY; process.env.CCTV_LIST_FILE = file; resetCctvForTests();
  const asked: string[] = [];
  globalThis.fetch = (async (u: string) => { asked.push(String(u)); return new Response(new Uint8Array(10), { headers: { 'content-type': 'video/mp4' } }); }) as typeof fetch;
  let now = 10_000_000; t.mock.method(Date, 'now', () => now);
  const clipUrl = async (id: string) => { resetClipCacheByTime(); await cameraClip(id); return asked.at(-1); };
  const resetClipCacheByTime = () => { now += 1; };
  try {
    writeFileSync(file, list('https://cctv.example/old.mp4')); utimesSync(file, 1000, 1000);
    const id = (await camerasNear({ lat: 34.8806, lng: 128.6211 })).items[0].id;
    assert.equal(await clipUrl(id), 'https://cctv.example/old.mp4');

    writeFileSync(file, list('https://cctv.example/new.mp4')); utimesSync(file, 2000, 2000);
    now += 61_000 + 10 * 60_000; // 1분 파일 확인 + 영상 캐시 시간 경과
    assert.equal(await clipUrl(id), 'https://cctv.example/new.mp4', '바뀐 파일을 재시작 없이 읽는다');

    writeFileSync(file, '{broken'); utimesSync(file, 3000, 3000);
    now += 61_000 + 10 * 60_000;
    assert.equal(await clipUrl(id), 'https://cctv.example/new.mp4', '깨진 파일이면 예전 목록 유지');
  } finally {
    globalThis.fetch = realFetch;
    if (saved !== undefined) process.env.ITS_API_KEY = saved;
    if (savedFile !== undefined) process.env.CCTV_LIST_FILE = savedFile; else delete process.env.CCTV_LIST_FILE;
    resetCctvForTests(); rmSync(dir, { recursive: true, force: true });
  }
});
