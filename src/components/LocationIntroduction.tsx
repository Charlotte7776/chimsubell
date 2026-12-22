import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, LocateFixed, MapPin, X } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { rememberIntroduction, shouldIntroduceLocation } from '../domain/firstVisit';
import { LocationPicker } from './LocationPicker';
import { Pictogram } from './Pictogram';
import { BRAND } from '../domain/brand';
import { BrandLogo } from './BrandLogo';

function storage() { try { return window.localStorage; } catch { return undefined; } }
export function LocationIntroductionView({ fallback = false, onGps, onManual, onClose }: {
  fallback?: boolean; onGps(): void; onManual(): void; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const el = dialog.current; el?.showModal(); title.current?.focus();
    return () => { el?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  // 11-01 가족 피드백: 처음 열면 무슨 앱인지 알려 주고 위치 정보 제공 동의를 묻는다(동의 = 현재 위치 사용).
  return <dialog ref={dialog} className="location-introduction location-consent" aria-labelledby="location-introduction-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    {fallback && <button type="button" className="introduction-close" aria-label="위치 안내 닫기" onClick={onClose}><X size={22}/></button>}
    {fallback
      ? <span className="introduction-symbol" aria-hidden="true"><Pictogram name="home" size={52}/></span>
      : <p className="introduction-brand"><BrandLogo size={52} title={`${BRAND.name} 로고`}/><span><strong>{BRAND.name}</strong><small>{BRAND.slogan}</small></span></p>}
    <h2 id="location-introduction-title" ref={title} tabIndex={-1}>{fallback ? '지역을 직접 골라도 괜찮아요' : '위치 기반 서비스입니다'}</h2>
    {fallback
      ? <p>현재 위치를 가져오지 못했거나 위치 사용을 취소했어요. 지역을 직접 골라 주세요.</p>
      : <><ul className="consent-features"><li><Pictogram name="warning" size={26}/>우리 동네 침수 위험을 알려 드려요</li><li><Pictogram name="shelter" size={26}/>가까운 대피시설과 가는 길을 보여 드려요</li></ul><p className="consent-question">위치 정보 제공에<br/>동의하십니까?</p><p className="consent-use">주변 침수 위험도와 대피소를 찾는 데 사용합니다.</p></>}
    {/* 11-01 2차 의견: 긍정 답을 먼저, 부정 답은 뒤에. */}
    <button type="button" className="introduction-primary" onClick={fallback ? onManual : onGps}>{fallback ? <Pictogram name="change" size={28}/> : <Pictogram name="consent" size={28}/>}<span>{fallback ? '지역 직접 선택' : <>예, 동의합니다<small>현재 위치로 확인</small></>}</span><ArrowRight size={20}/></button>
    <button type="button" className="introduction-secondary" onClick={fallback ? onGps : onManual}>{fallback ? <LocateFixed size={21}/> : <MapPin size={21}/>} {fallback ? '현재 위치 다시 확인' : '아니요 · 지역 직접 선택'}</button>
    <p className="introduction-note">현재 위치는 동의한 뒤에만 확인해요. 위치를 허용하지 않아도 지역을 직접 골라 쓸 수 있어요. 다음 실행을 위해 마지막 위치(약 100m 단위)만 이 휴대폰에 저장하고, 서버에는 저장하지 않아요.</p>
    <small>등록 대피시설의 실제 개방·빈자리는 별도 확인이 필요합니다.</small>
  </dialog>;
}

// 11-12 사용자 의견: 위치 확인 창이 3번 연속으로 떠서 피로하다.
// - 첫 방문: 소개 창에서 '예, 동의합니다' 한 번이면 바로 GPS를 읽는다(같은 동의 창을 다시 띄우지 않음).
// - '현재 지역 확인' 버튼(start='gps'): 동의 창 한 번 → GPS → 끝. 앞뒤의 지역 확인 창은 띄우지 않는다.
// - 지역 고르기(start='manual'): 지역 목록에서 고르면 바로 그 지역을 연다.
// GPS 결과 지역 이름은 홈 머리글에 '현재 위치'로 바로 보인다.
export function LocationIntroduction({ force = false, start, onDone }: { force?: boolean; start?: 'gps' | 'manual'; onDone?: () => void }) {
  const { currentScreen, demoState, trainingStep, requestCurrentLocation } = useAppContext();
  // Scenario links keep their task; they do not consume the real first visit.
  const eligible = force || (currentScreen === 'home' && demoState === '평상시' && trainingStep === null);
  const [mode, setMode] = useState<'intro' | 'locating' | 'fallback' | 'manual' | 'done'>(() => start === 'manual' ? 'manual' : start === 'gps' ? 'locating' : force || shouldIntroduceLocation(storage()) ? 'intro' : 'done');
  const mounted = useRef(true), started = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const finish = () => { rememberIntroduction(storage()); setMode('done'); onDone?.(); };
  const locate = async (consented: boolean) => {
    rememberIntroduction(storage()); setMode('locating');
    const success = await requestCurrentLocation({ consented });
    if (!mounted.current) return;
    if (success) finish(); else setMode('fallback');
  };
  // '현재 지역 확인'으로 열면 곧바로 1회 동의 창 → GPS. 개발 모드 이중 실행에도 한 번만.
  useEffect(() => { if (eligible && mode === 'locating' && !started.current) { started.current = true; void locate(false); } }, []);
  if (!eligible || mode === 'done') return null;
  if (mode === 'locating') return <div className="location-progress" role="status"><span className="feedback-spinner" aria-hidden="true"/>현재 위치 확인 중…</div>;
  if (mode === 'manual') return <LocationPicker onClose={finish}/>;
  return <LocationIntroductionView fallback={mode === 'fallback'} onGps={() => void locate(mode === 'intro')} onManual={() => { rememberIntroduction(storage()); setMode('manual'); }} onClose={finish}/>;
}
