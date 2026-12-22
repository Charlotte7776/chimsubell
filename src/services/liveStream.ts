import { LIVE_SOURCES } from '../domain/liveReception';
import type { LiveSource, LiveUpdate, UserLocation } from '../types';
import { responseMessage } from './responseMessage';

export async function readLiveStream(response: Response, coords: Pick<UserLocation, 'lat' | 'lng'>,
  receive: (event: LiveUpdate) => void, signal?: AbortSignal) {
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(responseMessage(payload,'기관별 자료 조회에 실패했습니다.'));
  }
  if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw new Error('기관별 수신 형식을 확인할 수 없습니다.');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', started = false, completed = false;
  const sources = new Set<LiveSource>();
  const cancelled = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancelled, { once: true });
  const dispatch = (frame: string) => {
    const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!data) return; // Keep-alive comments are not provider responses.
    let event: LiveUpdate;
    try { event = JSON.parse(data); } catch { throw new Error('기관별 응답 형식이 올바르지 않습니다.'); }
    if (!event || !Number.isFinite(Date.parse(event.at))) throw new Error('기관별 응답 시각을 확인할 수 없습니다.');
    if (completed) throw new Error('완료된 조회에 추가 응답이 도착했습니다.');
    if (event.type === 'start') {
      if (started || event.location?.lat !== coords.lat || event.location?.lng !== coords.lng) throw new Error('조회 위치와 기관 응답 위치가 다릅니다.');
      started = true;
    } else if (event.type === 'source') {
      if (!started || !LIVE_SOURCES.includes(event.source) || sources.has(event.source) || !event.data || typeof event.data !== 'object') throw new Error('기관별 응답 순서 또는 자료를 확인할 수 없습니다.');
      if (event.source === 'location' ? event.data.lat !== coords.lat || event.data.lng !== coords.lng || typeof event.data.address !== 'string' : typeof event.data.ok !== 'boolean') throw new Error('기관별 자료가 조회 조건과 일치하지 않습니다.');
      if ((event.source === 'traffic' || event.source === 'shelters') && event.data.items !== undefined &&
        (!Array.isArray(event.data.items) || event.data.items.some(item => !item || typeof item !== 'object'))) throw new Error('기관별 목록 형식이 올바르지 않습니다.');
      sources.add(event.source);
    } else if (event.type === 'complete') {
      if (!started || sources.size !== LIVE_SOURCES.length) throw new Error('일부 기관 자료가 도착하기 전에 조회가 종료되었습니다.');
      completed = true;
    } else throw new Error('알 수 없는 기관 응답입니다.');
    signal?.throwIfAborted();
    receive(event);
  };
  try {
    signal?.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let separator: RegExpExecArray | null;
      while ((separator = /\r?\n\r?\n/.exec(buffer))) {
        const boundary=separator.index;
        if (boundary > 2 * 1024 * 1024) throw new Error('기관별 응답 크기가 제한을 초과했습니다.');
        dispatch(buffer.slice(0, boundary).replace(/\r/g, ''));
        buffer = buffer.slice(boundary + separator[0].length);
      }
      if (buffer.length > 2 * 1024 * 1024) throw new Error('기관별 응답 크기가 제한을 초과했습니다.');
      if (done || completed) break;
    }
    if (!completed || buffer.trim()) throw new Error('기관별 수신 연결이 중간에 종료되었습니다. 도착한 자료만 유지합니다.');
  } finally {
    signal?.removeEventListener('abort', cancelled);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
