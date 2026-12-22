import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearQrEntry, isQrEntry, markQrEntry, withoutStart } from '../src/domain/qrEntry';
import { DISPLAY_MODE_KEY, readDisplayMode, startInStandardView } from '../src/domain/displayPreferences';

const store = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

test('QR start: a phone saved in senior mode opens in the standard view', () => {
  const s = store({ [DISPLAY_MODE_KEY]: 'senior' });
  assert.equal(startInStandardView('?start=standard', s), true);
  assert.equal(readDisplayMode(s), 'standard');
});
test('QR start: the normal address keeps a saved senior mode', () => {
  for (const search of ['', '?training=1', '?start=senior', '?start=']) {
    const s = store({ [DISPLAY_MODE_KEY]: 'senior' });
    assert.equal(startInStandardView(search, s), false);
    assert.equal(readDisplayMode(s), 'senior');
  }
});
test('QR start: only the start parameter is removed and other settings are untouched', () => {
  const s = store({ 'rainpath.text-scale.v1': '150' });
  assert.equal(startInStandardView('?training=1&start=standard', s), true);
  assert.equal(withoutStart('?training=1&start=standard'), '?training=1');
  assert.equal(withoutStart('?start=standard'), '');
  assert.equal(s.data['rainpath.text-scale.v1'], '150');
});
test('QR start: the location consent dialog opens directly, the normal address keeps the introduction', () => {
  assert.equal(isQrEntry(), false);
  markQrEntry(); assert.equal(isQrEntry(), true);
  clearQrEntry(); assert.equal(isQrEntry(), false);
  const app = readFileSync('src/App.tsx', 'utf8'), main = readFileSync('src/main.tsx', 'utf8');
  assert.match(app, /if \(!fromQr\) return <LocationIntroduction\/>/);
  assert.match(app, /ready \? <LocationIntroduction start="gps" onDone=\{clearQrEntry\}\/>/);
  assert.match(main, /startInStandardView\(window\.location\.search, window\.localStorage\)\) markQrEntry\(\)/);
});
test('QR start: blocked storage does not throw', () => {
  assert.equal(startInStandardView('?start=standard', { setItem: () => { throw Error('blocked'); } }), true);
});
