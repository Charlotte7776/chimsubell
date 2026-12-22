// 11-23 관제 지도 '침수 예상 구역' 겹치기. 시민 지도에는 색칠하지 않는다(구역 밖을 안전하다고 오해하지 않게).
import type { LiveFloodZone } from '../types';

/** 카카오 지도 레벨이 이보다 크면(더 넓게 보면) 칸이 화면 1점보다 작아 그리지 않는다. */
export const FLOOD_OVERLAY_MAX_LEVEL = 8;
/** 지도 위 시설·사건 중 '구역 안' 확인을 위해 조회할 최대 개수(서버 부담 제한). */
export const FLOOD_PIN_LOOKUP_LIMIT = 40;
export const FLOOD_OVERLAY_SOURCE = '환경부 홍수위험지도 100년 빈도(도시침수·지방하천·국가하천)';

export type MapBounds = { s: number; w: number; n: number; e: number };
export function floodOverlayUrl(b: MapBounds, width: number, height: number): string | null {
  const wpx = Math.min(1600, Math.max(1, Math.round(width))), hpx = Math.min(1600, Math.max(1, Math.round(height)));
  if (![b.s, b.w, b.n, b.e].every(Number.isFinite) || b.n <= b.s || b.e <= b.w) return null;
  const r = (v: number) => v.toFixed(5);
  return '/api/flood-zone/overlay?' + new URLSearchParams({ s: r(b.s), w: r(b.w), n: r(b.n), e: r(b.e), width: String(wpx), height: String(hpx) });
}
export const floodOverlayVisible = (level: number) => Number.isFinite(level) && level <= FLOOD_OVERLAY_MAX_LEVEL;
/** 지도 핀에 붙일 짧은 표시. 구역 밖이면 아무것도 붙이지 않는다. */
export function floodPinBadge(hit: Pick<LiveFloodZone, 'ok' | 'inZone' | 'depthLabel'> | null | undefined): string | null {
  if (!hit?.ok || hit.inZone !== true) return null;
  return hit.depthLabel ? `침수 예상 구역 · ${hit.depthLabel}` : '침수 예상 구역';
}
