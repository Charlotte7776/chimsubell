import React, { useEffect, useRef, useState } from 'react';
import { loadMaps } from '../components/MapPanel';
import type { ReplayFrame, ReviewFacility } from '../domain/replay';
import { syntheticHazard, trainingRoute } from '../domain/replay';

const color = (f: ReviewFacility) => f.flagged ? '#be4536' : f.kind === 'shelter' ? '#178572' : f.kind === 'underpass' ? '#a56417' : '#386ce2';
export function ReviewMap({ facilities, selected, onSelect, frame, synthetic }: { facilities: ReviewFacility[]; selected: ReviewFacility | null; onSelect: (f: ReviewFacility) => void; frame: ReplayFrame; synthetic: boolean }) {
  const element = useRef<HTMLDivElement>(null), map = useRef<any>(null), sdk = useRef<any>(null);
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; let observer: ResizeObserver | undefined;
    setReady(false); setError('');
    loadMaps().then(maps => {
      if (!active || !element.current) return;
      sdk.current = maps; map.current = new maps.Map(element.current, { center: new maps.LatLng(34.888, 128.625), level: 7 });
      observer = new ResizeObserver(() => { if (map.current) { const center = map.current.getCenter(); map.current.relayout(); map.current.setCenter(center); } });
      observer.observe(element.current); setReady(true);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; observer?.disconnect(); map.current = null; };
  }, [retry]);
  useEffect(() => {
    if (ready && selected && map.current) map.current.panTo(new sdk.current.LatLng(selected.lat, selected.lng));
  }, [ready, selected]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const maps = sdk.current, overlays: any[] = [];
    const pt = (f: { lat: number; lng: number }) => new maps.LatLng(f.lat, f.lng);
    facilities.forEach(f => {
      const button = document.createElement('button');
      button.className = 'review-pin' + (selected?.id === f.id ? ' selected' : ''); button.style.background = color(f);
      button.textContent = f.kind === 'shelter' ? '쉼' : f.kind === 'underpass' ? '하' : f.kind === 'water' ? `수위 ${frame.waterLevel ?? '—'}m` : '강수';
      button.title = f.name + (f.flagged ? ' · 좌표 확인 필요' : ''); button.setAttribute('aria-label', button.title);
      button.onclick = () => onSelect(f);
      const overlay = new maps.CustomOverlay({ map: map.current, position: pt(f), content: button, zIndex: selected?.id === f.id ? 5 : 2 }); overlays.push(overlay);
      if (f.end) overlays.push(new maps.Polyline({ map: map.current, path: [pt(f), pt(f.end)], strokeWeight: 4, strokeColor: color(f), strokeStyle: 'shortdash' }));
    });
    if (synthetic) {
      if (frame.blocked) overlays.push(new maps.Polygon({ map: map.current, path: syntheticHazard(frame).geometry!.map(pt), strokeColor: '#be4536', fillColor: '#e45642', fillOpacity: .25, strokeWeight: 2 }));
      const result = trainingRoute(frame);
      if (result.status !== 'unverified' && result.status !== 'unavailable') result.candidates.forEach(c => overlays.push(new maps.Polyline({ map: map.current, path: c.path.map(pt), strokeWeight: c.id === result.selectedId ? 5 : 2, strokeColor: c.status === 'blocked' ? '#c94c3b' : c.id === result.selectedId ? '#6d42c2' : '#8e9aa6', strokeStyle: 'dash' })));
    }
    return () => overlays.forEach(o => o.setMap(null));
  }, [ready, facilities, selected, onSelect, synthetic, frame.waterLevel, frame.blocked]);
  const x = (lng: number) => 25 + (lng - 128.58) / .1 * 750;
  const y = (lat: number) => 440 - (lat - 34.865) / .08 * 410;
  return <div className="review-map">
    <div ref={element} className="review-map-canvas" aria-label="현재 배경지도 위 시설 검토 지도" />
    {!ready && <div className="review-map-fallback"><div><strong>{error ? '배경지도 연결 없음 · 좌표 검토도' : '지도를 연결하고 있습니다'}</strong><p>아래 점은 실제 시설 좌표입니다. 도로·침수 경계를 나타내지 않습니다.</p>{error && <button onClick={() => setRetry(n => n + 1)}>지도 다시 연결</button>}</div><svg viewBox="0 0 800 470" role="img" aria-label="시설 좌표 분포도"><path d="M25 30V440H780" fill="none" stroke="#bacbd5"/>{facilities.map(f => <g key={f.id} role="button" tabIndex={0} aria-label={f.name} onClick={() => onSelect(f)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(f); } }}><circle cx={x(f.lng)} cy={y(f.lat)} r={selected?.id === f.id ? 10 : 6} fill={color(f)}/><title>{f.name}</title></g>)}<text x="28" y="462" fill="#52687b">경도 128.58 → 128.68 / 위도 34.865 → 34.945 · 도로망 아님</text></svg></div>}
    <div className="review-map-note">현재 지도·시설 목록 위 재생{synthetic ? ' · 보라색 선/붉은 도형은 가상 훈련' : ' · 침수 경계 미확보'}</div>
    {ready && <button className="review-map-reset" onClick={() => { map.current.setLevel(7); map.current.panTo(new sdk.current.LatLng(34.888, 128.625)); }}>시범지역 전체</button>}
  </div>;
}
