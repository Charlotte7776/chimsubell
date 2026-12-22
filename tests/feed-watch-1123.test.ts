import test from 'node:test';
import assert from 'node:assert/strict';
import { feedChips, FEED_WARN_MINUTES } from '../src/control/FeedWatchBar';

const now = Date.parse('2026-11-23T07:00:00Z');
const ago = (min: number) => new Date(now - min * 60000).toISOString();
const chip = (id: string, state: string, min: number) => feedChips(undefined, [{ id, label: id, state, at: ago(min) }], now)[0];

// 11-23 운영 점검: 하루 1번 받는 대피시설 명단이 늘 "확인 필요"로 떴다.
test('자료마다 정상 주기로 경고: 대피시설 24시간은 정상, 강수 109분은 정상, 도로 15분은 경고', () => {
  assert.equal(chip('shelters', 'received', 1439).tone, 'ok');
  assert.equal(chip('shelters', 'received', 27 * 60).tone, 'warn');
  assert.equal(chip('weather', 'received', 109).tone, 'ok');
  assert.equal(chip('weather', 'received', 130).tone, 'warn');
  assert.equal(chip('traffic', 'received', 15).tone, 'warn');
  assert.equal(FEED_WARN_MINUTES.shelters, 26 * 60);
});

test('오래된 자료는 "미수신"이 아니라 "지연"으로, 실제로 없을 때만 미수신', () => {
  const stale = chip('weather', 'stale', 200);
  assert.equal(stale.tone, 'warn'); assert.match(stale.text, /^지연/);
  const missing = chip('traffic', 'missing', 0);
  assert.equal(missing.tone, 'bad'); assert.equal(missing.text, '미수신');
});
