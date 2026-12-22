// 12-10 행사 현장에서 100명이 같은 와이파이로 동시에 여는 상황: 첫 방문에 받는 그림을 가볍게 지킨다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

test('first visit never downloads the large source artwork', async () => {
  for (const f of ['index.html', 'public/sw.js', 'public/manifest.webmanifest', 'src/components/BrandLogo.tsx', 'src/components/dangerAlarmRuntime.ts'])
    assert.ok(!(await readFile(f, 'utf8')).includes('chimsubell-character.png'), f);
  const sw = await readFile('public/sw.js', 'utf8');
  const shell = /const APP_SHELL = \[([^\]]+)\]/.exec(sw)![1].match(/\/brand\/[^']+/g)!;
  let total = 0;
  for (const p of shell) total += (await stat('public' + p)).size;
  assert.ok(shell.some(p => p.endsWith('chimsubell-mark-384.webp')));
  assert.ok(total < 250_000, `offline images ${total}B`);
  assert.ok((await stat('public/brand/chimsubell/chimsubell-mark-384.webp')).size < 40_000);
});
