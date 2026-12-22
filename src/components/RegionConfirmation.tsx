import React, { useEffect, useId, useRef } from 'react';
import { ChevronRight, MapPin, X } from 'lucide-react';
import { Pictogram } from './Pictogram';
import { ConfirmButton } from './ConfirmButton';
import { BrandLogo } from './BrandLogo';
import { BRAND } from '../domain/brand';

// 10-31 가족 이용자 제안: 큰 지역 이름 + 한 줄 설명 + 버튼 두 개. 뒷 화면은 CSS로 블러.
// brand: 첫 방문 때 처음 뜨는 창에만 로고+슬로건을 머리에 둔다(슬로건은 첫 화면에만).
// pending: GPS 좌표는 받았고 지역 이름을 아직 조회 중. hint: 이름 출처 설명(예: 주소 서비스 실패 시 근처 대표 지점).
export function RegionConfirmation({ label, gps = false, available = true, brand = false, pending = false, hint, onConfirm, onChange, onGps, onClose }: {
  label: string; gps?: boolean; available?: boolean; brand?: boolean; pending?: boolean; hint?: string;
  onConfirm(): void; onChange(): void; onGps?(): void; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null), id = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null, el = dialog.current;
    el?.showModal(); heading.current?.focus();
    return () => { el?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={dialog} className="location-introduction region-confirmation" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
    <button className="introduction-close" aria-label="지역 확인 닫기" onClick={onClose}><X size={22}/></button>
    {brand
      ? <p className="introduction-brand"><BrandLogo size={44} title={`${BRAND.name} 로고`}/><span><strong>{BRAND.name}</strong><small>{BRAND.slogan}</small></span></p>
      : <span className="introduction-symbol attention-icon" aria-hidden="true"><Pictogram name="change" size={52}/></span>}
    <h2 id={id} ref={heading} tabIndex={-1}>{gps ? '현재 지역이 맞나요?' : '이 지역을 살펴볼까요?'}</h2>
    <p className={`region-confirmation-label ${pending ? 'is-pending' : ''}`} role="status" aria-live="polite"><strong>{label}</strong><small>{gps ? hint ?? (pending ? 'GPS 현재 위치 · 이름 확인 중' : 'GPS 현재 위치') : '선택한 지역 · GPS로 확인한 내 위치는 아니에요'}</small></p>
    <p>{gps ? pending ? '위치는 받았어요. 지역 이름을 확인하는 중이에요. 잠시만요.' : available ? '주변의 침수 위험과 대피소를 알려드릴게요.' : '위치는 받았지만 지역 이름을 확인하지 못했어요. 다른 지역을 고르거나 다시 찾아 주세요.' : '이 지역의 침수 위험과 대피소를 알려드릴게요.'}</p>
    <ConfirmButton className="introduction-primary" disabled={!available || pending} onConfirm={onConfirm} doneLabel="확인됐어요"><span>{pending ? '이름 확인 중…' : '네, 이 위치로 볼래요'}</span><ChevronRight size={22} aria-hidden="true"/></ConfirmButton>
    <button className="introduction-secondary" onClick={onChange}>다른 지역 검색하기</button>
    {onGps && <button className="introduction-later introduction-gps" onClick={onGps}>GPS로 현재 위치 다시 찾기</button>}
  </dialog>;
}
