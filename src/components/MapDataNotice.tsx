import React from 'react';
import type { mapDataStatus } from '../domain/mapDataStatus';

// 11-24 개선안 6: 관제 지도 위 긴 안내가 지도를 가렸다 → 제목 + '0건 ≠ 안전' 한 줄, 누르면 전체 안내(내용은 그대로).
export function MapDataNotice({ status, simple = false }: { status: ReturnType<typeof mapDataStatus>; simple?: boolean }) {
  if (simple) return <aside className="map-data-notice" aria-label="지도 자료 상태와 주의사항" role="note">
    <strong>{status.title}</strong><p>표시가 없어도 안전한 길은 아니에요. 현장 통제와 공식 안내가 우선이에요.</p>
  </aside>;
  return <aside className="map-data-notice map-data-notice-fold" aria-label="지도 자료 상태와 주의사항" role="note">
    <details><summary><strong>{status.title}</strong><span>표시 0건은 안전 아님 · 현장 통제 우선</span></summary><p>{status.detail}</p></details>
  </aside>;
}
