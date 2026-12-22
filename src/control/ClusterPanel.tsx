import React from 'react';
import { Layers, Check, X, Sparkles } from 'lucide-react';
import type { SignalCluster } from '../domain/signalClusters';
import type { ClusterSummary } from '../server/clusterSummary';
import './cluster-1119.css';

/* 11-19 관제 "묶음 분석" 카드 목록: 제보·문자를 지역별 묶음으로 보여 주고, 담당자가 사건 등록/무시를 정한다. */
export type ClusterDecision = 'registered' | 'ignored' | 'withdrawn';
const DONE_LABEL: Record<ClusterDecision, string> = { registered: '등록됨', ignored: '무시함', withdrawn: '지도에서 내림' };
export function ClusterPanel({ clusters, summaries, decisions, onRegister, onIgnore, onWithdraw, published, synthetic, note, busy }: {
  clusters: SignalCluster[]; summaries: Record<string, ClusterSummary>; decisions: Record<string, ClusterDecision>;
  onRegister(c: SignalCluster, summary: string): void; onIgnore(c: SignalCluster): void; synthetic?: boolean; note?: string; busy?: boolean;
  onWithdraw?(c: SignalCluster): void; published?: Record<string, string>;
}) {
  const open = clusters.filter(c => !decisions[c.id]);
  const done = clusters.filter(c => decisions[c.id]);
  // 11-24 개선안 6: 묶음이 하나도 없으면 한 줄 띠로(data-empty).
  return <section className="desk-card cluster-panel" aria-label="제보·문자 묶음 분석" data-empty={!clusters.length || undefined}>
    <header><h2><Layers size={19}/>제보 몰린 곳 · 묶음 분석</h2><small>{synthetic ? '시연 · ' : ''}300m·3시간 안의 제보와 재난문자를 묶었습니다 · 확정은 담당자</small></header>
    {!clusters.length && <p className="cluster-empty">최근 6시간 안에 묶을 만한 제보·문자가 없습니다.</p>}
    <ol>{open.map((c, i) => { const s = summaries[c.id]; const merged = s?.merged.reduce((a, g) => a + g.length - 1, 0) ?? 0;
      return <li key={c.id} data-rank={i + 1}>
        <div className="cluster-head"><b>{i + 1}</b><strong>{s?.summary ?? c.summary}</strong></div>
        <p className="cluster-meta">{s?.source === 'ai' ? <span className="cluster-ai"><Sparkles size={12}/>AI 정리</span> : busy ? <span className="cluster-ai">AI 정리 중…</span> : <span className="cluster-rule">규칙 정리</span>}
          제보 {c.reports}건{merged ? `(같은 상황 ${merged}건 합침)` : ''} · 문자 {c.alerts}건{c.photos ? ` · 사진 ${c.photos}장` : ''}</p>
        <div className="cluster-actions"><button onClick={() => onRegister(c, s?.summary ?? c.summary)}><Check size={15}/>사건으로 등록</button><button className="quiet" onClick={() => onIgnore(c)}><X size={15}/>무시</button></div>
      </li>; })}</ol>
    {done.length > 0 && <div className={`cluster-done-box${done.some(c => published?.[c.id]) ? ' published' : ''}`}>
      <p className="cluster-done">{done.map(c => `${(summaries[c.id]?.summary ?? c.summary).split(' · ')[0]} ${DONE_LABEL[decisions[c.id]]}${published?.[c.id] ? ' · 시민 지도 표시 중' : ''}`).join(' · ')}</p>
      {onWithdraw && done.some(c => published?.[c.id]) && <div className="cluster-actions">{done.filter(c => published?.[c.id]).map(c =>
        <button key={c.id} className="quiet" onClick={() => onWithdraw(c)}><X size={15}/>{(summaries[c.id]?.summary ?? c.summary).split(' · ')[0]} 지도에서 내리기</button>)}</div>}
    </div>}
    {note && <small className="cluster-note">{note}</small>}
  </section>;
}
