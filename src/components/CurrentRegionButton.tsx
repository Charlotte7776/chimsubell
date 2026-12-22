import React, { useState, type ReactNode } from 'react';
import { LocateFixed } from 'lucide-react';

/** A bounded visual invitation; opening this button never grants GPS consent. */
export function CurrentRegionButton({ onClick, busy = false, confirmed = false, className = '', children, label = '현재 지역 확인' }: {
  onClick(): void; busy?: boolean; confirmed?: boolean; className?: string; children?: ReactNode; label?: string;
}) {
  const [noticed, setNoticed] = useState(false);
  return <button type="button" className={`current-region-button ${className}`}
    aria-label={label} aria-busy={busy || undefined} disabled={busy}
    data-attention={!noticed && !confirmed && !busy ? 'on' : 'off'}
    onFocus={() => setNoticed(true)} onPointerEnter={() => setNoticed(true)}
    onClick={() => { setNoticed(true); onClick(); }}>
    {children ?? <><span className="current-region-symbol" aria-hidden="true"><LocateFixed size={22}/></span><span>{busy ? '위치 확인 중' : '현재 지역 확인'}</span></>}
  </button>;
}
