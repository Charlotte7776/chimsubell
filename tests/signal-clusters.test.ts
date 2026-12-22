import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clusterSignals, type Signal } from '../src/domain/signalClusters';

const now = Date.parse('2026-08-17T03:00:00+09:00');
const at = (min: number) => new Date(now - min * 60000).toISOString();
const r = (id: string, min: number, lat: number, lng: number, label = '침수', photos = 0): Signal => ({ id, kind: 'report', at: at(min), lat, lng, label, text: '도로에 물이 찼어요', photos });

test('reports within 300m and 3 hours form one cluster; far ones stay apart; singles are dropped', () => {
  const s: Signal[] = [
    r('a', 40, 34.8846, 128.6280, '침수', 1), r('b', 30, 34.8850, 128.6285, '침수', 1), r('c', 20, 34.8842, 128.6275, '통행 불가'), r('d', 10, 34.8848, 128.6290),
    { id: 'm1', kind: 'alert', at: at(25), lat: 34.88461, lng: 128.62804, label: '통제·금지', text: '고현천 하상도로 전면 통제', place: '고현천 하상도로' },
    r('far1', 15, 34.8966, 128.6900), r('far2', 12, 34.8968, 128.6903),
    r('lonely', 5, 34.75, 128.65),
  ];
  const c = clusterSignals(s, now);
  assert.equal(c.length, 2);
  assert.equal(c[0].reports, 4); assert.equal(c[0].alerts, 1); assert.equal(c[0].place, '고현천 하상도로');
  assert.equal(c[0].summary, '고현천 하상도로 주변 · 침수 제보 4건 + 통제 문자 1건 · 30분 사이 · 사진 2장');
  assert.ok(c[0].priority > c[1].priority);
  assert.equal(c[1].reports, 2);
});

test('signals older than 6 hours or more than 3 hours apart are not chained', () => {
  const c = clusterSignals([r('old', 7 * 60, 34.8846, 128.628), r('x', 5 * 60, 34.8846, 128.628), r('y', 60, 34.8847, 128.628)], now);
  assert.equal(c.length, 0);
});
