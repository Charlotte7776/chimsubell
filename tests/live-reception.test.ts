import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LiveHub, type SourceReaders } from '../src/server/liveHub';
import { initialReception, LIVE_SOURCES, liveLoading, liveReceptionReducer, emptySnapshot } from '../src/domain/liveReception';
import { dataReception, feedStateLabel } from '../src/domain/dataReception';
import { homeDisclosure } from '../src/domain/homePresentation';
import { DataReceptionView } from '../src/components/DataReceptionCard';
import { HomeRiskCard } from '../src/components/HomeRiskCard';
import { readLiveStream } from '../src/services/liveStream';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { LiveSource, LiveSourceUpdate, LiveUpdate } from '../src/types';

const now = Date.parse('2026-10-14T06:00:00Z'), at = new Date(now).toISOString();
const coords = { lat: 34.8806, lng: 128.6211 }, location = { ...coords, address: 'unit-test-only' };
const weather = { ok: true, observedAt: at, currentRainfall: 80, expectedRainfall1h: 0, forecastAt: new Date(now + 3600000).toISOString() };
const facility = { id: 'unit-test-only', name: '합성 시험 시설', lat: coords.lat, lng: coords.lng, distance: 1, estimatedTimeWalk: 15, estimatedTimeDrive: 3, capacityAvailable: false, isHigherGround: false, wheelchairAccessible: false, status: '운영정보 미제공' as const, phone: '' };
const data = { location, weather, river: { ok: false, message: 'test-only failure' }, shelters: { ok: true, fetchedAt: at, items: [facility] }, traffic: { ok: true, fetchedAt: at, items: [] }, radar: { ok: true, connected: true, dataAvailable: true, width: 2305, height: 2881, observedAt: at, receivedAt: at } };
const event = (source: LiveSource): LiveSourceUpdate => ({ type: 'source', source, data: data[source], at } as LiveSourceUpdate);
const start: LiveUpdate = { type: 'start', location: coords, at };
const complete: LiveUpdate = { type: 'complete', at };
const allEvents = () => [start, ...LIVE_SOURCES.map(event), complete];
const fail = (error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : 'test-only failure' });
const readers = (): SourceReaders => Object.fromEntries(LIVE_SOURCES.map(source => [source, async (point: typeof coords) => source === 'location' ? { ...point, address: 'unit-test-only' } : data[source]])) as SourceReaders;
const gate = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const frame = (value: LiveUpdate, crlf = false) => `data: ${JSON.stringify(value)}${crlf ? '\r\n\r\n' : '\n\n'}`;
const response = (text: string, byteByByte = false) => {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream<Uint8Array>({ start(controller) {
    if (byteByByte) for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); else controller.enqueue(bytes);
    controller.close();
  } }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
};

test('independent hub emits weather and facilities while river is still unresolved', async () => {
  const river = gate<typeof data.river>(), sources: string[] = [], updates: LiveUpdate[] = [];
  const sourceReaders = readers(); sourceReaders.river = () => river.promise;
  const hub = new LiveHub(sourceReaders, fail, () => now);
  const subscription = hub.subscribe(coords, value => { updates.push(value); if (value.type === 'source') sources.push(value.source); });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.ok(sources.includes('weather')); assert.ok(sources.includes('shelters'));
  assert.ok(!sources.includes('river')); assert.ok(!updates.some(value => value.type === 'complete'));
  river.resolve(data.river);
  const snapshot = await subscription.completion;
  assert.equal(snapshot.shelters.items?.length, 1); assert.equal(snapshot.weather.currentRainfall, 80);
  assert.equal(snapshot.river.ok, false); assert.equal(snapshot.risk?.level, '위험');
  assert.equal(updates.at(-1)?.type, 'complete'); subscription.unsubscribe();
});

test('one provider exception becomes only that provider failure, never an all-feed failure', async () => {
  const sourceReaders = readers(); sourceReaders.river = async () => { throw new Error('test-only timeout'); };
  const updates: LiveUpdate[] = [];
  const snapshot = await new LiveHub(sourceReaders, fail, () => now).subscribe(coords, value => updates.push(value)).completion;
  assert.equal(snapshot.weather.ok, true); assert.equal(snapshot.shelters.ok, true);
  assert.equal(snapshot.river.message, 'test-only timeout');
  assert.equal(updates.filter(value => value.type === 'source').length, 6);
});

test('late subscribers replay partial data and share the same single provider fan-out', async () => {
  const river = gate<typeof data.river>(), counts = Object.fromEntries(LIVE_SOURCES.map(source => [source, 0]));
  const base = readers(), wrapped = Object.fromEntries(LIVE_SOURCES.map(source => [source, async (point: typeof coords) => { counts[source]++; return source === 'river' ? river.promise : base[source](point); }])) as SourceReaders;
  const hub = new LiveHub(wrapped, fail, () => now);
  const first = hub.subscribe(coords, () => {}); await new Promise<void>(resolve => setImmediate(resolve));
  const replay: LiveUpdate[] = [], second = hub.subscribe(coords, value => replay.push(value));
  assert.ok(replay.some(value => value.type === 'source' && value.source === 'shelters'));
  assert.ok(!replay.some(value => value.type === 'source' && value.source === 'river'));
  river.resolve(data.river); assert.equal(await first.completion, await second.completion);
  const cached: LiveUpdate[] = []; await hub.subscribe(coords, value => cached.push(value)).completion;
  for (const count of Object.values(counts)) assert.equal(count, 1);
  assert.equal(cached.at(-1)?.type, 'complete');
});

test('disconnecting one subscriber does not cancel another subscriber or shared provider data', async () => {
  const river = gate<typeof data.river>(), sourceReaders = readers(); sourceReaders.river = () => river.promise;
  const hub = new LiveHub(sourceReaders, fail, () => now), a: LiveUpdate[] = [], b: LiveUpdate[] = [];
  const first = hub.subscribe(coords, value => a.push(value)), second = hub.subscribe(coords, value => b.push(value));
  first.unsubscribe(); const count = a.length; river.resolve(data.river);
  await second.completion; assert.equal(a.length, count); assert.equal(b.at(-1)?.type, 'complete');
});

test('completed source cache expires and bounded live jobs reject overload', async () => {
  let time = now, calls = 0;
  const base = readers(); base.weather = async () => { calls++; return weather; };
  const hub = new LiveHub(base, fail, () => time, 100, 1);
  await hub.subscribe(coords, () => {}).completion; await hub.subscribe(coords, () => {}).completion; assert.equal(calls, 1);
  time += 101; await hub.subscribe(coords, () => {}).completion; assert.equal(calls, 2);
  const river = gate<typeof data.river>(); base.river = () => river.promise; time += 101;
  const active = hub.subscribe(coords, () => {});
  assert.throws(() => hub.subscribe({ ...coords, lat: 36 }, () => {}), /사용 중/);
  river.resolve(data.river); await active.completion;
});

test('very close but distinct query coordinates do not share another location result', async () => {
  const hub = new LiveHub(readers(), fail, () => now);
  const other = { ...coords, lat: coords.lat + .000001 };
  const [a, b] = await Promise.all([hub.subscribe(coords, () => {}).completion, hub.subscribe(other, () => {}).completion]);
  assert.equal(a.location.lat, coords.lat); assert.equal(b.location.lat, other.lat); assert.notEqual(a, b);
});

test('partial reception preserves strong observed hazard instead of waiting for river', () => {
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  state = liveReceptionReducer(state, { type: 'update', generation: 1, event: event('weather') });
  assert.equal(state.pending.weather, false); assert.equal(state.pending.river, true);
  assert.equal(state.snapshot?.risk?.level, '위험'); assert.equal(state.snapshot?.river.ok, false);
  const disclosure = homeDisclosure({ risk: state.snapshot!.risk!, snapshot: state.snapshot, loading: true, pending: state.pending, now });
  assert.equal(disclosure.pending, false); assert.ok(disclosure.badges.includes('수위 조회 중'));
  const html = renderToStaticMarkup(React.createElement(HomeRiskCard, { risk: state.snapshot!.risk!, disclosure, lastUpdated: '시험 시각' }));
  assert.match(html, /<h1>위험<\/h1>/); assert.match(html, /침수·통제 구간/);
});

test('early facility lists are usable and river stays querying, not missing or zero', () => {
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  for (const source of ['weather', 'shelters'] as const) state = liveReceptionReducer(state, { type: 'update', generation: 1, event: event(source) });
  assert.equal(state.snapshot?.shelters.items?.[0].id, facility.id);
  const feeds = dataReception(state.snapshot, now, false, state.pending);
  assert.equal(feeds.find(value => value.id === 'river')?.state, 'waiting');
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds, coverage: state.snapshot!.risk!.coverage!, loading: true }));
  assert.match(html, /2\/5 수신/); assert.match(html, /조회 중/); assert.doesNotMatch(html, />미수신<\/(?:strong|span)>/);
  assert.equal(state.snapshot?.river.waterLevel, undefined);
});

test('same-location refresh keeps original received timestamps while marking each source pending', () => {
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  state = liveReceptionReducer(state, { type: 'update', generation: 1, event: event('weather') });
  const first = state.snapshot!;
  state = liveReceptionReducer(state, { type: 'begin', generation: 2, location });
  assert.equal(state.snapshot, first); assert.equal(state.snapshot!.weather.observedAt, at);
  const feed = dataReception(state.snapshot, now, false, state.pending).find(value => value.id === 'weather')!;
  assert.equal(feedStateLabel(feed), '수신 · 갱신 중');
});

test('location changes clear all old source values and reject late previous-generation packets', () => {
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  state = liveReceptionReducer(state, { type: 'update', generation: 1, event: event('weather') });
  state = liveReceptionReducer(state, { type: 'begin', generation: 2, location: { lat: 36, lng: 127, address: 'new test-only query' } });
  assert.equal(state.snapshot?.weather.ok, false); assert.equal(state.snapshot?.weather.currentRainfall, undefined);
  const selected = state;
  assert.equal(liveReceptionReducer(state, { type: 'update', generation: 1, event: event('weather') }), selected);
  assert.equal(liveReceptionReducer(state, { type: 'failure', generation: 1, message: 'old', at }), selected);
  assert.equal(liveReceptionReducer(state, { type: 'update', generation: 2, event: event('location') }), selected);
  assert.equal(state.snapshot?.location.lat, 36);
});

test('midstream failure retains arrived data but invalidates all remaining previous values', () => {
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  for (const source of ['weather', 'shelters'] as const) state = liveReceptionReducer(state, { type: 'update', generation: 1, event: event(source) });
  state = liveReceptionReducer(state, { type: 'failure', generation: 1, message: 'test-only interrupted stream', at });
  assert.equal(state.snapshot?.weather.ok, true); assert.equal(state.snapshot?.shelters.items?.length, 1);
  assert.equal(state.snapshot?.river.ok, false); assert.equal(state.snapshot?.river.message, 'test-only interrupted stream');
  assert.ok(Object.values(state.pending).every(value => !value)); assert.equal(state.snapshot?.risk?.level, '위험');
});

test('initial and incomplete snapshots never increase receipt count or risk coverage', () => {
  const state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  const feeds = dataReception(state.snapshot, now, false, state.pending);
  assert.ok(feeds.every(value => value.state === 'waiting')); assert.ok(feeds.every(value => value.pending));
  assert.equal(state.snapshot?.updatedAt, '');
  const html = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds, coverage: 0, loading: true }));
  assert.match(html, /기관 자료 확인 중/); assert.doesNotMatch(html, /0\/5 수신/);
});

test('stream parsing handles fragmented UTF-8, CRLF and keepalive comments', async () => {
  const updates = allEvents(); (updates.find(value => value.type === 'source' && value.source === 'location') as any).data = { ...location, address: '한글 시험 주소' };
  const result: LiveUpdate[] = [];
  await readLiveStream(response(': keep-alive\r\n\r\n' + updates.map(value => frame(value, true)).join(''), true), coords, value => result.push(value));
  assert.equal(result.length, 8); assert.equal((result[1] as any).data.address, '한글 시험 주소');
});

test('stream EOF fails explicitly but leaves already-delivered partial responses usable', async () => {
  const received: LiveUpdate[] = [];
  await assert.rejects(() => readLiveStream(response(frame(start) + frame(event('weather'))), coords, value => received.push(value)), /중간에 종료/);
  assert.equal(received.length, 2);
});

test('stream rejects wrong query, duplicate provider, premature completion and malformed JSON', async () => {
  const cases = [
    frame({ ...start, location: { lat: 36, lng: 127 } } as LiveUpdate),
    frame(start) + frame(event('weather')) + frame(event('weather')),
    frame(start) + frame(complete),
    'data: not-json\n\n',
    frame(start) + 'data: {"type":"source","source":"unknown","data":{"ok":true},"at":"'+at+'"}\n\n',
  ];
  for (const text of cases) await assert.rejects(() => readLiveStream(response(text), coords, () => {}));
});

test('cancelling a stream stops further provider callbacks and releases its reader', async () => {
  const controller = new AbortController(), received: LiveUpdate[] = [];
  const body = new ReadableStream<Uint8Array>({ start(stream) { stream.enqueue(new TextEncoder().encode(frame(start) + frame(event('weather')))); } });
  await assert.rejects(() => readLiveStream(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }), coords, value => {
    received.push(value); if (value.type === 'source') controller.abort();
  }, controller.signal), /abort/i);
  assert.equal(received.length, 2); assert.equal(body.locked, false);
});

test('stream HTTP rate-limit and invalid content type are not silently treated as reception', async () => {
  await assert.rejects(() => readLiveStream(new Response(JSON.stringify({ message: 'test-only rate limit' }), { status: 429 }), coords, () => {}), /rate limit/);
  await assert.rejects(() => readLiveStream(new Response('{}'), coords, () => {}), /형식/);
});

test('HTTP stream reaches the client and its UI state before the slow institution completes', async () => {
  const river = gate<typeof data.river>(), early = gate<void>(), sourceReaders = readers();
  sourceReaders.river = () => river.promise;
  const hub = new LiveHub(sourceReaders, fail, () => now);
  const server = createServer((_request, reply) => {
    reply.setHeader('Content-Type', 'text/event-stream');
    const subscription = hub.subscribe(coords, value => reply.write(frame(value)));
    reply.once('close', subscription.unsubscribe);
    void subscription.completion.then(() => reply.end());
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  let state = liveReceptionReducer(initialReception, { type: 'begin', generation: 1, location });
  let consuming: Promise<void> | undefined;
  try {
    const signal = AbortSignal.timeout(5000);
    const streamed = await fetch(`http://127.0.0.1:${port}`, { signal });
    consuming = readLiveStream(streamed, coords, value => {
      state = liveReceptionReducer(state, { type: 'update', generation: 1, event: value });
      if (state.snapshot?.weather.ok && state.snapshot.shelters.ok && state.pending.river) early.resolve();
    }, signal);
    await Promise.race([early.promise, consuming.then(() => { throw new Error('river should still be pending'); })]);
    assert.equal(state.snapshot?.weather.currentRainfall, 80); assert.equal(state.snapshot?.shelters.items?.length, 1);
    assert.equal(state.pending.river, true); assert.equal(state.snapshot?.river.waterLevel, undefined);
    assert.equal(state.snapshot?.risk?.level, '위험');
    river.resolve(data.river); await consuming; assert.equal(state.pending.river, false);
  } finally {
    river.resolve(data.river); await consuming?.catch(() => {});
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
