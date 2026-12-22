// 11-26 Codex 웹 점검 P2·P3 수정 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readConfirmedZones, isValidConfirmedZone, CONFIRMED_ZONES_KEY, buildConfirmedZone } from '../src/domain/confirmedZones';
import { screenFromUrl, URL_SCREENS } from '../src/domain/screenHistory';
import { trainingFromSearch, parseTrainingMessage, trainingMessage, TRAINING_STEP_FRESH_MS } from '../src/domain/trainingSync';
import { addViewportFallbacks, addHasFallbacks, assetManifestFrom } from '../src/build/legacySupport';
import { HAS_TRACKED_CLASSES } from '../src/polyfills';

const now = Date.parse('2026-11-26T12:00:00Z');
const store = (v: unknown) => ({ getItem: (k: string) => k === CONFIRMED_ZONES_KEY ? JSON.stringify(v) : null, setItem() {} });

test('P2 broken saved confirmed zones are dropped, valid ones kept', () => {
  const good = buildConfirmedZone('confirmed:a', { lat: 34.88, lng: 128.62, radius: 120, type: '침수', place: '고현', reports: 3, lastAt: '2026-11-26T11:00:00Z' }, now);
  assert.equal(isValidConfirmedZone(good, now), true);
  const bad = [{ ...good, id: 'confirmed:neg', radius: -1 }, { ...good, id: 'confirmed:nan', radius: Number.NaN }, { ...good, id: 'confirmed:geo', geometry: [{ lat: 1, lng: 1 }] },
    { ...good, id: 'confirmed:type', type: '산사태' }, { ...good, id: 'confirmed:lat', lat: 999 }, { ...good, id: 'confirmed:old', expiresAt: '2026-11-26T11:59:00Z' }, null, 'x', 7];
  assert.deepEqual(readConfirmedZones(store([...bad, good]), now).map(z => z.id), ['confirmed:a']);
});

test('P2 ?screen=alert opens home instead of a blank body', () => {
  assert.equal(screenFromUrl('https://x.test/?screen=alert'), 'home');
  assert.equal(screenFromUrl('https://x.test/?screen=map'), 'map');
  assert.equal(URL_SCREENS.includes('alert'), false);
});

test('P3 only training=0..4 starts the synthetic training mode', () => {
  for (const s of ['?training=', '?training=5', '?training=-1', '?training=x', '?training=1.0', '']) assert.equal(trainingFromSearch(s), null, s);
  for (let i = 0; i <= 4; i++) assert.equal(trainingFromSearch(`?training=${i}`), i);
  const ctx = fs.readFileSync('src/AppContext.tsx', 'utf8');
  assert.doesNotMatch(ctx, /has\('training'\)/);
});

test('P2 /demo step sync: postMessage + ready handshake, stale saved steps ignored', () => {
  assert.equal(parseTrainingMessage(trainingMessage(3, now)), 3);
  assert.equal(parseTrainingMessage(JSON.stringify(trainingMessage(2, now))), 2);
  assert.equal(parseTrainingMessage(JSON.stringify({ step: 1, at: now })), 1); // 예전 저장 형식
  assert.equal(parseTrainingMessage({ type: 'other', step: 1 }), null);
  assert.equal(parseTrainingMessage({ step: 9 }), null);
  assert.equal(parseTrainingMessage('{bad'), null);
  assert.equal(parseTrainingMessage(trainingMessage(2, now - TRAINING_STEP_FRESH_MS - 1), now), null);
  assert.equal(parseTrainingMessage(trainingMessage(2, now - 1000), now), 2);
  const demo = fs.readFileSync('src/validation/DemoStudio.tsx', 'utf8');
  assert.match(demo, /postMessage\(message,window\.location\.origin\)/);
  assert.match(demo, /e\.origin===window\.location\.origin/);
  const ctx = fs.readFileSync('src/AppContext.tsx', 'utf8');
  assert.match(ctx, /e\.origin!==window\.location\.origin/);
  assert.match(ctx, /TRAINING_READY/);
});

test('P2 build adds vh fallback before dvh and .has-x rules after :has(.x)', () => {
  assert.equal(addViewportFallbacks('.a{min-height:100dvh;color:red}'), '.a{min-height:100vh;min-height:100dvh;color:red}');
  assert.equal(addViewportFallbacks('.a{max-height:calc(100dvh - 24px)}'), '.a{max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)}');
  assert.equal(addViewportFallbacks('.a{--h:100dvh}'), '.a{--h:100dvh}');
  assert.equal(addViewportFallbacks('.a{height:10px}'), '.a{height:10px}');
  assert.equal(addHasFallbacks('body:has(.danger-alarm-bar) .x{height:1px}'), 'body:has(.danger-alarm-bar) .x{height:1px}body.has-danger-alarm-bar .x{height:1px}');
  assert.equal(addHasFallbacks('@media(max-width:9px){.m:has(.map-empty){top:0}}'), '@media(max-width:9px){.m:has(.map-empty){top:0}.m.has-map-empty{top:0}}');
  assert.equal(addHasFallbacks('.c:has(input:focus-visible){outline:0}'), '.c:has(input:focus-visible){outline:0}');
  const m = assetManifestFrom(['assets/a-1.js', 'assets/b.css', 'index.html', 'assets/logo.png', 'sw.js']);
  assert.deepEqual(m.files, ['/assets/a-1.js', '/assets/b.css']);
  assert.match(m.version, /^[0-9a-z]+$/);
});

test('P2 every :has(.class) in client CSS is tracked by the runtime shim', () => {
  const found = new Set<string>();
  const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p); else if (f.name.endsWith('.css')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/:has\(\s*\.([a-zA-Z0-9_-]+)\s*\)/g)) found.add(m[1]);
  } };
  walk('src');
  for (const cls of found) assert.ok(HAS_TRACKED_CLASSES.includes(cls), cls);
});

test('P2 service worker precaches screen files from asset-manifest.json', () => {
  const sw = fs.readFileSync('public/sw.js', 'utf8');
  assert.match(sw, /fetch\('\/asset-manifest\.json'/);
  assert.match(sw, /\^\\\/assets\\\/\[\^\/\]\+\\\.\(js\|css\)\$/);
  assert.match(fs.readFileSync('src/main.tsx', 'utf8'), /rainpath-precache/);
  assert.match(fs.readFileSync('vite.config.ts', 'utf8'), /asset-manifest\.json/);
});
