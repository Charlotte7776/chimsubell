import test from 'node:test';
import assert from 'node:assert/strict';
import { installPolyfills } from '../src/polyfills.ts';
import { recentAutoReload, AUTO_RELOAD_GAP_MS } from '../src/components/ScreenBoundary.tsx';

test('11-26 polyfills: AbortSignal.timeout/any, Object.hasOwn, at() are filled when missing', async () => {
  class FakeController { signal: any; constructor() { const listeners: Function[] = []; this.signal = { aborted: false, reason: undefined, addEventListener: (_: string, f: Function) => listeners.push(f), removeEventListener: () => {}, _l: listeners }; }
    abort(r?: unknown) { if (this.signal.aborted) return; this.signal.aborted = true; this.signal.reason = r; for (const f of this.signal._l) f({ target: this.signal }); } }
  const AS: any = {};
  const arr: any = function () {}; arr.prototype = {};
  const str: any = function () {}; str.prototype = {};
  const g: any = { AbortSignal: AS, AbortController: FakeController, Object: {}, Array: arr, String: str };
  installPolyfills(g);
  assert.equal(typeof AS.timeout, 'function');
  assert.equal(typeof AS.any, 'function');
  const s = AS.timeout(5);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(s.aborted, true);
  const a = new FakeController(), b = new FakeController();
  const any = AS.any([a.signal, b.signal]);
  b.abort('x');
  assert.equal(any.aborted, true); assert.equal(any.reason, 'x');
  assert.equal(g.Object.hasOwn({ k: 1 }, 'k'), true);
  assert.equal(g.Object.hasOwn({}, 'toString'), false);
  const at = arr.prototype.at;
  assert.equal(at.call([1, 2, 3], -1), 3);
  assert.equal(at.call([1, 2, 3], 5), undefined);
});

test('11-26 polyfills keep native implementations', () => {
  const native = AbortSignal.timeout;
  installPolyfills();
  assert.equal(AbortSignal.timeout, native);
});

test('11-26 client code has no regex lookbehind (Safari < 16.4 throws on load)', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const bad: string[] = [];
  const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (f.name !== 'server') walk(p); }
    else if (/\.(ts|tsx)$/.test(f.name) && /\(\?<[=!]/.test(fs.readFileSync(p, 'utf8'))) bad.push(p);
  } };
  walk('src');
  assert.deepEqual(bad, []);
});

test('11-26 throwIfAborted polyfill throws only after abort', () => {
  const proto: any = {}; const g: any = { AbortSignal: Object.assign(function () {}, { prototype: proto, timeout: () => ({}), any: () => ({}) }), AbortController: function () {}, Object: { hasOwn: () => true }, Array: { prototype: { at() {} } }, String: { prototype: { at() {} } } };
  installPolyfills(g);
  assert.equal(typeof proto.throwIfAborted, 'function');
  assert.doesNotThrow(() => proto.throwIfAborted.call({ aborted: false }));
  assert.throws(() => proto.throwIfAborted.call({ aborted: true, reason: new Error('stop') }), /stop/);
});

test('11-26 ScreenBoundary: no second automatic reload within a minute', () => {
  const now = 1_000_000;
  assert.equal(recentAutoReload(now, { getItem: () => String(now - 5_000) }), true);
  assert.equal(recentAutoReload(now, { getItem: () => String(now - AUTO_RELOAD_GAP_MS - 1) }), false);
  assert.equal(recentAutoReload(now, { getItem: () => null }), false);
  assert.equal(recentAutoReload(now, { getItem: () => { throw new Error('blocked'); } }), false);
});
