import type { LiveLoadingSources, LiveSnapshot, LiveSourceUpdate, LiveUpdate, UserLocation } from '../types';
import { assessRisk } from './risk';

export const LIVE_SOURCES = ['location', 'weather', 'river', 'radar', 'shelters', 'traffic'] as const;
export const liveLoading = (value: boolean): LiveLoadingSources => ({ location: value, weather: value, river: value, radar: value, shelters: value, traffic: value });
export function emptySnapshot(location: UserLocation): LiveSnapshot {
  return { location, weather: { ok: false }, river: { ok: false }, radar: { ok: false }, shelters: { ok: false }, traffic: { ok: false }, updatedAt: '' };
}
export function applyLiveUpdate(snapshot: LiveSnapshot, event: LiveSourceUpdate): LiveSnapshot {
  const next = { ...snapshot, [event.source]: event.data, updatedAt: event.at };
  next.risk = assessRisk({ weather: next.weather, river: next.river, traffic: next.traffic ?? { ok: false } }, Date.parse(event.at));
  return next;
}
export interface LiveReceptionState {
  generation: number;
  snapshot: LiveSnapshot | null;
  pending: LiveLoadingSources;
  error: string | null;
}
export const initialReception: LiveReceptionState = { generation: 0, snapshot: null, pending: liveLoading(false), error: null };
export type LiveReceptionAction =
  | { type: 'begin'; generation: number; location: UserLocation }
  | { type: 'update'; generation: number; event: LiveUpdate }
  | { type: 'failure'; generation: number; message: string; at: string };
export function liveReceptionReducer(state: LiveReceptionState, action: LiveReceptionAction): LiveReceptionState {
  if (action.type === 'begin') {
    if (action.generation <= state.generation) return state;
    const same = state.snapshot?.location.lat === action.location.lat && state.snapshot?.location.lng === action.location.lng;
    return { generation: action.generation, snapshot: same ? state.snapshot : emptySnapshot(action.location), pending: liveLoading(true), error: null };
  }
  // A cancelled request or another location must never overwrite the current query.
  if (action.generation !== state.generation || !state.snapshot) return state;
  if (action.type === 'failure') {
    let snapshot = state.snapshot;
    for (const source of LIVE_SOURCES) {
      if (!state.pending[source]) continue;
      const data = source === 'location' ? { ...snapshot.location, address: '주소 확인 불가' } : { ok: false, message: action.message };
      snapshot = applyLiveUpdate(snapshot, { type: 'source', source, data, at: action.at } as LiveSourceUpdate);
    }
    return { ...state, snapshot, pending: liveLoading(false), error: action.message };
  }
  const event = action.event;
  if (event.type !== 'source' || !state.pending[event.source]) return state;
  if (event.source === 'location' && (event.data.lat !== state.snapshot.location.lat || event.data.lng !== state.snapshot.location.lng)) return state;
  return { ...state, snapshot: applyLiveUpdate(state.snapshot, event), pending: { ...state.pending, [event.source]: false } };
}
