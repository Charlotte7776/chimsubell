import React from 'react';
import { Pictogram } from './Pictogram';
import { ArrowUpRight, Map } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { MapPanel } from './MapPanel';

export function AreaMapPreview({ simple = false, collapsed = false }: { simple?: boolean; collapsed?:boolean }) {
  const { navigate } = useAppContext();
  return <section className={`area-map-preview${collapsed?' map-preview-compact':''}`} aria-label="조회 지역 지도 미리보기">
    <div className="area-map-heading"><h2><Pictogram name="map" size={32} className="attention-icon"/>우리 동네 지도</h2><button type="button" onClick={() => navigate('map')}>{simple ? '지도 크게 보기' : '크게 보기'}<ArrowUpRight size={20}/></button></div>
    {!collapsed&&<div className="area-map-canvas"><MapPanel showShelters={false} simpleNotice={simple}/></div>}
    {!simple && <p>표시가 없어도 안전하다는 뜻은 아닙니다. 현장 통제와 공식 안내를 먼저 확인하세요.</p>}
  </section>;
}
