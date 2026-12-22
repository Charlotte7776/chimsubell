import React, { useId, useState } from 'react';
import { Ear, Eye } from 'lucide-react';
import { Pictogram } from './Pictogram';
import { vibrateLevel } from './useLevelVibration';
import type { VibrationLevel } from '../domain/levelVibration';
import type { AccessibilityFeature, AccessibilityPrefs } from '../domain/accessibilityPrefs';

// 11-22 장애인 모드: 어르신 모드처럼 큰 스위치 하나로 켜고, 켜면 '보기 어려워요 / 듣기 어려워요'를 고른다(둘 다 가능). 세부 설정은 접어 둔다.
// 어르신 모드는 화면 구성을, 장애인 모드는 같은 위험 정보를 듣고·보고·느끼는 방법을 바꾼다. 둘은 서로 독립이다.
const FEATURES: { key: AccessibilityFeature; label: string }[] = [
  { key: 'autoRead', label: '첫 화면 자동 읽기 · 소리로 듣기' },
  { key: 'vibrate', label: '위험 단계별 진동' },
  { key: 'contrast', label: '고대비 (진한 글자·굵은 테두리)' },
];
const PREVIEW: { level: VibrationLevel; label: string }[] = [
  { level: 'low', label: '낮음 · 1번' }, { level: 'caution', label: '주의 · 2번' }, { level: 'danger', label: '경계·위험 · 길게 3번' },
];
export function accessibilitySummary(p: AccessibilityPrefs) {
  if (!p.on) return '장애인 모드 꺼짐';
  const who = [p.vision && '보기 어려워요', p.hearing && '듣기 어려워요'].filter(Boolean).join(' + ');
  const on = FEATURES.filter(f => p[f.key]).map(f => f.label.split(' · ')[0].replace(/ \(.*\)/, ''));
  if (!who && !on.length) return '장애인 모드 켜짐 · 아래에서 필요한 도움을 골라 주세요';
  return `장애인 모드 켜짐${who ? ` · ${who}` : ''}${on.length ? ` · ${on.join(', ')}` : ''}`;
}
export function AccessibilitySettingsView({ prefs, saved = true, onMaster, onPreset, onFeature }: {
  prefs: AccessibilityPrefs; saved?: boolean; onMaster(on: boolean): void; onPreset(preset: 'vision' | 'hearing', on: boolean): void; onFeature(feature: AccessibilityFeature, on: boolean): void;
}) {
  const id = useId();
  const [felt, setFelt] = useState<string>('');
  const preview = async (level: VibrationLevel, label: string) => { const ok = await vibrateLevel(level); setFelt(ok ? `${label} 진동을 울렸어요` : '이 기기는 진동을 지원하지 않아요(PC·아이폰)'); };
  return <section className="a11y-settings" aria-label="장애인 모드 설정">
    <label className="senior-mode-toggle a11y-master" htmlFor={`${id}-master`}>
      <span className="toggle-icon"><Pictogram name="accessible" size={34}/></span>
      <span><strong>장애인 모드</strong><span id={`${id}-master-d`}>소리·진동으로 알려요</span></span>
      <input id={`${id}-master`} type="checkbox" role="switch" checked={prefs.on} onChange={e => onMaster(e.target.checked)} aria-describedby={`${id}-master-d`}/>
    </label>
    {/* 11-23 사용자 의견(글이 너무 많다): 상태 문장은 화면에서 숨기고 화면 읽기에만 알린다. 저장 실패만 보인다. */}
    <p className="sr-only" role="status">{accessibilitySummary(prefs)}</p>
    {!saved && <p className="display-mode-status">이 기기에 저장하지 못했어요</p>}
    {prefs.on && <div className="a11y-choices" role="group" aria-label="필요한 도움 고르기 (둘 다 가능)">
      <label className="senior-mode-toggle a11y-preset" htmlFor={`${id}-vision`}>
        <span className="toggle-icon"><Eye size={30} aria-hidden="true"/></span>
        <span><strong>보기 어려워요</strong><span id={`${id}-vision-d`}>읽어 주기 · 큰 글자</span></span>
        <input id={`${id}-vision`} type="checkbox" role="switch" checked={prefs.vision} onChange={e => onPreset('vision', e.target.checked)} aria-describedby={`${id}-vision-d`}/>
      </label>
      <label className="senior-mode-toggle a11y-preset" htmlFor={`${id}-hearing`}>
        <span className="toggle-icon"><Ear size={30} aria-hidden="true"/></span>
        <span><strong>듣기 어려워요</strong><span id={`${id}-hearing-d`}>진동 · 큰 경고</span></span>
        <input id={`${id}-hearing`} type="checkbox" role="switch" checked={prefs.hearing} onChange={e => onPreset('hearing', e.target.checked)} aria-describedby={`${id}-hearing-d`}/>
      </label>
      <details className="a11y-detail">
        <summary>세부 설정</summary>
        {FEATURES.map(f => <label key={f.key} className="a11y-feature" htmlFor={`${id}-${f.key}`}>
          <span>{f.label}</span>
          <input id={`${id}-${f.key}`} type="checkbox" role="switch" checked={prefs[f.key]} onChange={e => onFeature(f.key, e.target.checked)}/>
        </label>)}
        <div className="a11y-vibe-preview" role="group" aria-label="진동 미리 느껴 보기">
          <strong>진동 미리 느껴 보기</strong>
          <div>{PREVIEW.map(v => <button key={v.level} type="button" onClick={() => void preview(v.level, v.label)}>{v.label}</button>)}</div>
          <small role="status">{felt || '판단 보류일 때는 진동하지 않아요.'}</small>
        </div>
      </details>
    </div>}
  </section>;
}
