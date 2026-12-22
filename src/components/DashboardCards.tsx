import React from 'react';
import { ArrowUpRight, CheckCircle2, CircleHelp, Clock3, Database, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AIRiskAnalysis } from '../types';
import type { HomeDisclosure } from '../domain/homePresentation';
import { feedStateLabel, type FeedStatus } from '../domain/dataReception';
import { receiptTime } from './DataReceptionCard';
import { displayNumber } from './RiskEvidence';
import type { RainIntensity } from '../domain/rainIntensity';
import { RainIntensityBadge } from './RainIntensityBadge';
import { riskActionForDisplay, riskStageCaution } from '../domain/riskCommunication';

export function DashboardRiskSummary({ risk, disclosure, onInspect }: {
  risk: AIRiskAnalysis; disclosure: HomeDisclosure; onInspect: () => void;
}) {
  return <article className="desk-risk" data-level={risk.level ?? '판단 보류'} aria-label="현재 위험과 행동 안내">
    <div className="desk-risk-heading"><span><ShieldAlert size={18}/>현재 위험 수준</span><button onClick={onInspect}>판단 근거<ArrowUpRight size={15}/></button></div>
    <div className="desk-risk-stage"><div className="desk-risk-value"><strong>{risk.level ?? '판단 보류'}</strong><span>보조지수 <b>{displayNumber(risk.score, 0)}</b> / 100</span></div>{riskStageCaution(risk.level) && <p className="risk-stage-caution">{riskStageCaution(risk.level)}</p>}</div>
    <div className="desk-risk-flags">{disclosure.badges.map(badge => <span key={badge}>{badge}</span>)}</div>
    <p className="desk-action"><span>지금 확인할 일</span>{riskActionForDisplay(risk)}</p>
    <p className="desk-risk-note">{disclosure.note} 침수확률·공식 경보가 아닙니다.</p>
  </article>;
}

export function DashboardMetric({ icon, label, value, unit, detail, at, note, timeDisplay, intensity, tone, synthetic=false }: {
  icon: React.ReactNode; label: string; value: string; unit: string; detail: string; at?: string; note: string; timeDisplay?: React.ReactNode; intensity?: RainIntensity; tone?: string; synthetic?: boolean;
}) {
  return <article className={`desk-metric metric-tone tone-${intensity?.tone??tone??'plain'}`}>
    <div className="desk-metric-heading"><span>{label}</span>{icon}</div>
    {intensity&&<RainIntensityBadge intensity={intensity} synthetic={synthetic}/>}
    <strong className="desk-metric-value">{value}<small>{unit}</small></strong>
    <p>{detail}</p><small className="desk-metric-note">{note}</small>
    {timeDisplay ?? <time>{receiptTime(at)}</time>}
  </article>;
}

export function DashboardSources({ feeds, synthetic, onOpen }: { feeds: FeedStatus[]; synthetic: boolean; onOpen: () => void }) {
  if (synthetic) return <section className="desk-synthetic-note" aria-label="합성 시연 안내"><ShieldAlert size={19}/><p><strong>합성 시연 데이터</strong>위험지수·시설·경로는 시연값입니다. 실제 API 수신 상태와 혼합하지 않습니다.</p></section>;
  const labels = { weather: '강수·예보', river: '하천 수위', traffic: '도로 위험', shelters: '대피시설', radar: '레이더 · 보조' };
  return <section className="desk-sources" aria-label="기관별 수신 상태">
    <div className="desk-sources-title"><Database size={18}/><strong>데이터 수신</strong><span>도착한 자료부터 표시</span></div>
    <div className="desk-source-items">{feeds.map(feed => <button key={feed.id} onClick={onOpen} className={`desk-source ${feed.state}`} aria-busy={feed.pending}>
      <span>{labels[feed.id]}{feed.pending ? <RefreshCw size={14} className="animate-spin"/> : feed.state === 'received' ? <CheckCircle2 size={14}/> : feed.state === 'stale' || feed.state === 'retained' ? <Clock3 size={14}/> : <CircleHelp size={14}/>}</span>
      <strong>{feedStateLabel(feed)}</strong><small>{feed.state === 'waiting' ? '응답 대기' : receiptTime(feed.at)}</small>
    </button>)}</div>
  </section>;
}
