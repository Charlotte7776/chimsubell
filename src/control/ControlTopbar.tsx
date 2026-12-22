// 11-24 사용자 요청: 관제 상단 바를 모든 화면(실데이터·가상 상황·시민 제보·과거 사건)에서 하나로.
// 메뉴: 상황 개요 · (위험 분석) · 대피시설 · 시민 제보 · 더보기(데이터 현황·사건 대응·판단 기준·가이드).
// 데이터 모드: 실데이터 / 가상 상황 4종 / 과거 사건(실제 기록 재생). '연속 시연'·'과거 사건 재생' 링크는 없앴다.
import React, { useEffect, useRef } from 'react';
import { Activity, BookOpen, ChevronDown, ClipboardCheck, Database, FlaskConical, LayoutDashboard, MessageSquareWarning, ShieldCheck, Smartphone } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { BRAND } from '../domain/brand';
import type { DemoState } from '../types';

export type TopView = 'overview' | 'analysis' | 'shelters' | 'reviews' | 'sources' | 'incidents' | 'more' | 'replay';
export type TopMode = DemoState | '과거 사건';
export const TOP_MODES: TopMode[] = ['평상시', '호우주의보', '침수위험', '도로 통제', '대피경로 재탐색', '과거 사건'];
const MODE_LABEL = (m: TopMode) => m === '평상시' ? '실데이터' : m === '과거 사건' ? '과거 사건 (실제 기록)' : `${m} (실제 사례)`;
const MAIN: Array<{ id: TopView; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'overview', label: '상황 개요', icon: LayoutDashboard }, { id: 'analysis', label: '위험 분석', icon: Activity },
  { id: 'shelters', label: '대피시설', icon: ShieldCheck }, { id: 'reviews', label: '시민 제보', icon: MessageSquareWarning },
];
const MORE: Array<{ id: TopView; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'sources', label: '데이터 현황', icon: Database }, { id: 'incidents', label: '사건 대응', icon: ClipboardCheck }, { id: 'more', label: '판단 기준·가이드', icon: BookOpen },
];
export const TOP_LABEL: Record<TopView, string> = { overview: '상황 개요', analysis: '위험 분석', shelters: '대피시설', reviews: '시민 제보', sources: '데이터 현황', incidents: '사건 대응', more: '더보기', replay: '과거 사건' };

/* 화면 밖(다른 페이지)으로 가야 할 때의 주소. 시민 제보는 실데이터면 운영자 검토 화면, 가상이면 관제 안 탭. */
export function topHref(id: TopView, mode: TopMode): string {
  if (id === 'reviews') return mode === '평상시' || mode === '과거 사건' ? '/operations?mode=live' : `/dashboard?scenario=${encodeURIComponent(mode)}&view=reviews`;
  if (id === 'replay') return '/incident-replay';
  const q = new URLSearchParams(); if (mode !== '평상시' && mode !== '과거 사건') q.set('scenario', mode); if (id !== 'overview') q.set('view', id);
  return '/dashboard' + (q.toString() ? '?' + q : '');
}
export function goMode(m: TopMode) {
  if (m === '과거 사건') { window.location.href = '/incident-replay'; return; }
  window.location.href = m === '평상시' ? '/dashboard' : `/dashboard?scenario=${encodeURIComponent(m)}`;
}

export function ControlTopbar({ current, mode, showAnalysis = false, onNav, onMode, badge, nationalActive = true }: {
  current: TopView; mode: TopMode; showAnalysis?: boolean; nationalActive?: boolean;
  /* 같은 화면 안에서 바꿀 수 있으면 true를 돌려준다(아니면 주소로 이동). */
  onNav?: (id: TopView) => boolean; onMode?: (m: TopMode) => void; badge?: number;
}) {
  const more = useRef<HTMLDetailsElement>(null);
  useEffect(() => { const close = (e: MouseEvent) => { if (more.current?.open && !more.current.contains(e.target as Node)) more.current.open = false; }; document.addEventListener('click', close); return () => document.removeEventListener('click', close); }, []);
  const go = (id: TopView) => { if (more.current) more.current.open = false; if (!onNav?.(id)) window.location.href = topHref(id, mode); };
  const inMore = MORE.some(m => m.id === current);
  return <header className="ct-bar">
    <a href="/dashboard" className="ct-brand"><BrandLogo size={34}/><strong>{BRAND.name}</strong><span>재난 대응 관제</span></a>
    <nav className="ct-nav" aria-label="관제 메뉴">
      {MAIN.filter(m => m.id !== 'analysis' || showAnalysis || current === 'analysis').map(m => <button key={m.id} type="button" data-section={m.id} aria-current={current === m.id && (m.id !== 'overview' || nationalActive) ? 'page' : undefined} onClick={() => go(m.id)}><m.icon size={16}/>{m.label}{m.id === 'reviews' && !!badge && <em className="ct-badge">{badge}</em>}</button>)}
      <details ref={more} className="ct-more" data-current={inMore || undefined}>
        <summary aria-current={inMore ? 'page' : undefined}><BookOpen size={16}/>더보기<ChevronDown size={14}/></summary>
        <div className="ct-more-menu" role="menu">{MORE.map(m => <button key={m.id} type="button" role="menuitem" aria-current={current === m.id ? 'page' : undefined} onClick={() => go(m.id)}><m.icon size={16}/>{m.label}</button>)}</div>
      </details>
    </nav>
    <label className="ct-mode"><FlaskConical size={17}/><span>데이터 모드</span>
      <select aria-label="데이터 모드 전환" value={mode} onChange={e => { const m = e.target.value as TopMode; if (onMode) onMode(m); else goMode(m); }}>{TOP_MODES.map(m => <option key={m} value={m}>{MODE_LABEL(m)}</option>)}</select>
    </label>
    <a className="ct-app" href="/"><Smartphone size={16}/>시민 앱</a>
  </header>;
}
