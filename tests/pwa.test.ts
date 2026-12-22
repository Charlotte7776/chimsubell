import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('PWA identity, localized launcher label and scope are explicit', async () => {
  const manifest = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.match(manifest.name, /RainPath/);
  assert.equal(manifest.short_name, '침수벨');
  assert.equal(manifest.prefer_related_applications, false);
});

test('selected ChimsuBell artwork uses a correctly declared high-resolution square PNG', async () => {
  const manifest = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
  assert.ok(manifest.icons.some((item: any) => item.purpose === 'any'));
  // The selected transparent artwork has not been certified for a maskable safe zone.
  assert.ok(manifest.icons.every((item: any) => item.purpose === 'any'));
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\/brand\/chimsubell\/chimsubell-[a-z0-9-]+\.png$/);
    assert.equal(icon.type, 'image/png');
    const png = await readFile(`public${icon.src}`);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.ok(width >= 512 && width === height);
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), height);
  }
});

test('Apple/favicons use the selected artwork and API responses remain outside offline cache', async () => {
  const html = await readFile('index.html', 'utf8');
  assert.match(html, /rel="apple-touch-icon" href="\/brand\/chimsubell\/chimsubell-icon-192\.png"/);
  const png = await readFile('public/brand/chimsubell/chimsubell-icon-192.png');
  assert.equal(png.readUInt32BE(16), 192);
  assert.equal(png.readUInt32BE(16), png.readUInt32BE(20));
  const sw = await readFile('public/sw.js', 'utf8');
  assert.match(sw, /rainpath-v12-light-images-20261210/);
  assert.match(sw, /asset-manifest\.json/); // 11-26 화면 파일 미리 저장
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\) return/);
  const manifest = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
  for (const icon of manifest.icons) assert.ok(sw.includes(icon.src));
});
