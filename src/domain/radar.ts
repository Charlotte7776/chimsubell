import type { LiveRadar } from '../types';
import { observationTime } from './risk';

export const RADAR_MAX_AGE_MINUTES = 60;

// Both receipt and product times stay fixed when an older valid product is used.
export function usableRadar(value: LiveRadar | undefined, now = Date.now()): boolean {
  if (!value?.ok || !value.connected || value.dataAvailable !== true) return false;
  const observed = observationTime(value.observedAt), received = observationTime(value.receivedAt);
  return Number.isFinite(observed) && Number.isFinite(received) && observed <= received && received <= now &&
    now - observed <= RADAR_MAX_AGE_MINUTES * 60_000;
}
