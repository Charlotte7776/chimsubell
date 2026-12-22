import React, { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { DISPLAY_MODE_KEY, TEXT_SCALE_KEY, markManualScale, parseDisplayMode, parseTextScale, readDisplayMode, readTextScale, rememberScaleBeforeVision, scaleAfterVisionOff, writeDisplayMode, writeTextScale, type DisplayMode, type DisplayStorage, type TextScale } from './domain/displayPreferences';
import { ACCESSIBILITY_KEY, LEGACY_VOICE_KEY, applyPreset, readAccessibility, setMaster, writeAccessibility, type AccessibilityFeature, type AccessibilityPrefs } from './domain/accessibilityPrefs';

function browserStorage(): DisplayStorage | undefined {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; } catch { return undefined; }
}
type DisplayPreferences = {
  seniorMode: boolean; saved: boolean; setSeniorMode(enabled: boolean): void;
  /* 11-22: 장애인 모드(접근성 설정). 어르신 모드와 서로 독립이라 어르신 터치로 바꿔도 유지된다. voiceGuide는 기존 호환용 '자동 읽기' 값. */
  a11y: AccessibilityPrefs; setA11yOn(on: boolean): void; setPreset(preset: 'vision' | 'hearing', on: boolean): void; setFeature(feature: AccessibilityFeature, on: boolean): void;
  textScale: TextScale; setTextScale(scale: TextScale): void;
  voiceGuide: boolean; setVoiceGuide(enabled: boolean): void;
};
const Context = createContext<DisplayPreferences | null>(null);
export function DisplayPreferencesProvider({ children }: { children: ReactNode }) {
  const [mode,setMode] = useState<DisplayMode>(() => readDisplayMode(browserStorage()));
  const [a11y,setA11y] = useState<AccessibilityPrefs>(() => readAccessibility(browserStorage()));
  const [textScale,setScale] = useState<TextScale>(() => readTextScale(browserStorage()));
  const [saved,setSaved] = useState(true);
  const setSeniorMode = useCallback((enabled: boolean) => {
    const next = enabled === true ? 'senior' : 'standard';
    setMode(next); setSaved(writeDisplayMode(browserStorage(),next));
  },[]);
  const update = useCallback((change: (p: AccessibilityPrefs) => AccessibilityPrefs) => {
    setA11y(prev => { const next = change(prev); setSaved(writeAccessibility(browserStorage(), next)); return next; });
  },[]);
  // 사용자가 글자 크기를 직접 고르면 그 값을 존중한다(장애인 모드를 꺼도 되돌리지 않음).
  const setTextScale = useCallback((scale: TextScale) => { setScale(scale); markManualScale(browserStorage()); setSaved(writeTextScale(browserStorage(), scale)); }, []);
  // 11-23 사용자 의견: 보기 어려워요가 키운 150%는 장애인 모드(또는 보기 어려워요)를 끄면 원래 크기로 돌아가야 한다.
  const restoreScale = useCallback((visionWasOn: boolean) => {
    // 계산은 바로 한 번만(updater 안에서 저장소를 바꾸면 개발 모드 이중 실행 때 두 번 바뀜).
    const storage = browserStorage();
    const now = readTextScale(storage);
    const next = scaleAfterVisionOff(storage, now, visionWasOn);
    if (next !== now) { writeTextScale(storage, next); setScale(next); }
  }, []);
  const setA11yOn = useCallback((on: boolean) => {
    const visionWasOn = readAccessibility(browserStorage()).vision;
    update(p => setMaster(p, on === true));
    if (!on) restoreScale(visionWasOn);
  }, [update, restoreScale]);
  const setPreset = useCallback((preset: 'vision' | 'hearing', on: boolean) => {
    update(p => applyPreset(p, preset, on === true));
    // 보기 어려워요를 켜면 글자를 150% 이상으로 키운다(이미 더 크면 그대로). 끄면 키우기 전 크기로 되돌린다.
    if (preset === 'vision' && on) {
      const storage = browserStorage(); const now = readTextScale(storage);
      rememberScaleBeforeVision(storage, now);
      const next = now < 150 ? 150 : now;
      writeTextScale(storage, next); setScale(next);
    }
    if (preset === 'vision' && !on) restoreScale(true);
  }, [update, restoreScale]);
  const setFeature = useCallback((feature: AccessibilityFeature, on: boolean) => update(p => ({ ...p, on: true, [feature]: on === true })), [update]);
  const setVoiceGuide = useCallback((enabled: boolean) => setPreset('vision', enabled), [setPreset]);
  useEffect(() => {
    // Other tabs may change these appearance preferences. Ignore unrelated
    // keys/storage areas; clearing local settings restores the default view.
    const changed = (event: StorageEvent) => {
      if (event.storageArea !== browserStorage()) return;
      if (event.key === DISPLAY_MODE_KEY || event.key === null) { setMode(parseDisplayMode(event.newValue)); setSaved(true); }
      if (event.key === ACCESSIBILITY_KEY || event.key === LEGACY_VOICE_KEY || event.key === null) { setA11y(readAccessibility(browserStorage())); setSaved(true); }
      if (event.key === TEXT_SCALE_KEY || event.key === null) { setScale(parseTextScale(event.newValue)); setSaved(true); }
    };
    window.addEventListener('storage',changed);
    return () => window.removeEventListener('storage',changed);
  },[]);
  // 글자 크기: 머리글·메뉴는 그대로 두고 본문(#citizen-content)의 글자만 키운다(text-size-adjust, a11y-1115.css). 크게 키우면 두 칸 배치를 한 칸으로 바꾼다.
  // 화면 확대(zoom)는 쓰지 않는다(배치가 깨지고 지도 터치 위치가 어긋남). 100%면 아무것도 하지 않는다.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (textScale === 100) { root.style.removeProperty('--text-scale'); delete root.dataset.textScale; }
    else { root.style.setProperty('--text-scale', String(textScale / 100)); root.dataset.textScale = String(textScale); }
  }, [textScale]);
  const classes = [mode === 'senior' && 'display-senior-preference', a11y.on && a11y.contrast && 'a11y-contrast', a11y.on && a11y.hearing && 'a11y-hearing'].filter(Boolean).join(' ') || undefined;
  return <Context.Provider value={{seniorMode:mode === 'senior',saved,setSeniorMode,a11y,setA11yOn,setPreset,setFeature,textScale,setTextScale,voiceGuide:a11y.on && a11y.autoRead,setVoiceGuide}}><div className={classes} style={{display:'contents'}}>{children}</div></Context.Provider>;
}
export function useDisplayPreferences() {
  const value = useContext(Context);
  if (!value) throw new Error('DisplayPreferencesProvider is required.');
  return value;
}
