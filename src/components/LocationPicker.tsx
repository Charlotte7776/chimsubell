import React, { useEffect, useRef, lazy, Suspense } from 'react';
import { MapPin, X } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { QUICK_QUERY_LOCATIONS } from '../domain/queryLocations';
const NationalRegionPicker=lazy(()=>import('./NationalRegionPicker').then(m=>({default:m.NationalRegionPicker})));

// Existing query presets, not GPS readings or validated pilot regions.
const locations = QUICK_QUERY_LOCATIONS;
// 11-12 사용자 의견(확인 창 피로): 지역을 고르면 '이 지역을 살펴볼까요?'를 다시 묻지 않고 바로 연다.
// 선택한 지역 이름은 홈 머리글에 '조회 위치'로 보인다(GPS 내 위치 아님 표시는 그대로).
export function LocationPicker({ onClose }: { onClose: () => void }) {
  const { chooseLocation } = useAppContext();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => { el?.close(); }; }, []);
  const setSelected = (selected: {lat:number;lng:number;name:string}) => { onClose(); void chooseLocation(selected, { remember: true }); };
  return <dialog ref={dialog} className="location-dialog" aria-labelledby="location-picker-title" onCancel={onClose}>
    <div className="location-dialog-heading"><h2 id="location-picker-title">조회 위치 변경</h2><button onClick={onClose} aria-label="위치 선택 닫기"><X size={21}/></button></div>
    <p className="location-picker-help">살펴볼 지역을 고르세요.</p>
    <div className="location-options location-shortcuts" aria-label="지역 바로가기">{locations.map(location => <button key={location.name} onClick={() => setSelected(location)}><MapPin size={18}/>{location.label}</button>)}</div>
    <Suspense fallback={<p role="status">전국 지역표 불러오는 중…</p>}><NationalRegionPicker onSelect={region=>setSelected(region)}/></Suspense>
    <small className="location-scope">조회 지점 기준 · 내 GPS 위치나 지역 전체 안전 판정이 아니에요.</small>
  </dialog>;
}
