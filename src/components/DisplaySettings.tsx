import React, { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useDisplayPreferences } from '../DisplayPreferences';
import { SeniorIcon } from './SeniorIcon';
import { AccessibilitySettingsView } from './AccessibilitySettings';
import type { AccessibilityFeature, AccessibilityPrefs } from '../domain/accessibilityPrefs';
import { TEXT_SCALES, type TextScale } from '../domain/displayPreferences';

// 11-22 글자 크기: 100~200%를 고른다. 휴대폰 글자 크기와 따로 앱 화면만 키운다(어르신·장애인 모드와 무관하게 누구나).
export function TextScaleControl({ value, onChange }: { value: TextScale; onChange(scale: TextScale): void }) {
  const id = useId();
  return <div className="text-scale-control" role="group" aria-labelledby={`${id}-t`}>
    <strong id={`${id}-t`}>글자 크기 <span>{value}%</span></strong>
    <div className="text-scale-options">{TEXT_SCALES.map(s => <button key={s} type="button" aria-pressed={value === s} aria-label={`글자 크기 ${s}%`} onClick={() => onChange(s)}><span style={{ fontSize: `${12 + (s - 100) / 10}px` }} aria-hidden="true">가</span>{s}%</button>)}</div>
  </div>;
}
export function DisplaySettingsView({ enabled, a11y, saved = true, textScale, onChange, onMaster, onPreset, onFeature, onTextScale, onHome }: {
  enabled: boolean; a11y?: AccessibilityPrefs; saved?: boolean; textScale?: TextScale; onChange(enabled: boolean): void;
  onMaster?(on: boolean): void; onPreset?(preset: 'vision' | 'hearing', on: boolean): void; onFeature?(feature: AccessibilityFeature, on: boolean): void;
  onTextScale?(scale: TextScale): void; onHome(): void;
}) {
  const id = useId();
  // 저장 추임새: 스위치를 바꾸면 "저장됐어요"를 잠깐 보여준다.
  const [justSaved, setJustSaved] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = () => { setJustSaved(true); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setJustSaved(false), 1600); };
  return <section className="display-settings" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>화면 보기 설정</h2>
    <label className="senior-mode-toggle" htmlFor={`${id}-toggle`}>
      <span className="toggle-icon"><SeniorIcon size={34}/></span>
      <span><strong>어르신 모드</strong><span id={`${id}-description`}>큰 글씨·쉬운 화면</span></span>
      <input id={`${id}-toggle`} type="checkbox" role="switch" checked={enabled} onChange={event => { onChange(event.target.checked); flash(); }} aria-describedby={`${id}-description`}/>
    </label>
    <p className="sr-only" role="status">{enabled ? '어르신 모드 켜짐' : '어르신 모드 꺼짐'}</p>
    {a11y && onMaster && onPreset && onFeature && <AccessibilitySettingsView prefs={a11y} saved={saved} onMaster={on => { onMaster(on); flash(); }} onPreset={(p, on) => { onPreset(p, on); flash(); }} onFeature={(f, on) => { onFeature(f, on); flash(); }}/>}
    {textScale && onTextScale && <TextScaleControl value={textScale} onChange={s => { onTextScale(s); flash(); }}/>}
    {justSaved && saved && <p className="display-saved-flash" role="status"><Check size={20} aria-hidden="true"/>저장됐어요</p>}
    {!saved && <p className="display-save-warning" role="status">설정을 저장하지 못했어요. 지금은 적용되지만 다시 열면 유지되지 않을 수 있어요.</p>}
    <button type="button" onClick={onHome}>첫 화면에서 확인</button>
  </section>;
}
export function DisplaySettings({ onHome, includeAccessibility=true }: { onHome(): void; includeAccessibility?:boolean }) {
  const { seniorMode,saved,setSeniorMode,a11y,setA11yOn,setPreset,setFeature,textScale,setTextScale } = useDisplayPreferences();
  return <DisplaySettingsView enabled={seniorMode} a11y={includeAccessibility?a11y:undefined} saved={saved} textScale={textScale} onChange={setSeniorMode} onMaster={setA11yOn} onPreset={setPreset} onFeature={setFeature} onTextScale={setTextScale} onHome={onHome}/>;
}
