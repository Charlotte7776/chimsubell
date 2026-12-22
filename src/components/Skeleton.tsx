import React from 'react';

// 스켈레톤 로딩: 자료를 불러오는 동안 글 대신 회색 틀을 보여 "처리 중"임을 알린다. 값이나 판단은 표시하지 않는다.
export function Skeleton({ lines = 3, title = true, label = '자료를 불러오는 중' }: { lines?: number; title?: boolean; label?: string }) {
  return <div className="skeleton-card" role="status" aria-busy="true" aria-label={label}>
    {title && <span className="skeleton skeleton-title"/>}
    {Array.from({ length: lines }, (_, i) => <span key={i} className="skeleton skeleton-line" style={{ width: `${92 - (i % 3) * 18}%` }}/>)}
    <span className="loading-caption">{label}…</span>
  </div>;
}
export function SkeletonScreen() {
  return <div className="skeleton-screen"><Skeleton lines={2}/><Skeleton lines={3}/><Skeleton title={false} lines={2}/></div>;
}
