import React from 'react';
import { useAppContext } from '../AppContext';
import type { RiskFactor } from '../types';
import { OFFICIAL_ALERT_NOTICE, riskActionForDisplay } from '../domain/riskCommunication';
export const displayNumber = (value: number | null | undefined, digits = 1) => typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)).toLocaleString('ko-KR') : '—';

export function RiskFactorList({ factors }: { factors: RiskFactor[] }) {
  return <div className="factor-list"><p className="factor-explainer">요인별 환산 점수 · 침수 확률이 아닙니다. 가중치와 환산 점수는 서로 다릅니다.</p>
    {factors.map(factor => <div className={`factor ${factor.available ? '' : 'factor-unavailable'}`} key={factor.id}>
      <div><span>{factor.label} <small>가중치 {Math.round(factor.weight * 100)}%</small></span><strong>{factor.value}</strong></div>
      {factor.available && factor.score !== null ? <><div className="factor-track" aria-label={`${factor.label} 환산 점수 ${factor.score}점`}><i style={{ width: `${Math.max(0, Math.min(100, factor.score))}%` }}/></div><small>환산 {factor.score}점 / 100 · {factor.detail}</small></>
        : <><div className="factor-missing">미확인 · 판단에서 제외</div><small>{factor.detail}</small></>}
    </div>)}
  </div>;
}

export function RiskEvidence({ compact = false }: { compact?: boolean }) {
  const { mockData } = useAppContext(), risk = mockData.aiAnalysis;
  const detail = <>
    <RiskFactorList factors={risk.factors ?? []}/>
    <p>강수 관측 35% · 다음 1시간 예보 25% · 하천 20% · 도로 제보 20%. 강한 강수와 실제 통제에는 최소 위험점수를 적용합니다.</p>
    <div className="basis-list">{risk.references?.map(reference => <a key={reference.id} href={reference.url} target={reference.url ? '_blank' : undefined} rel={reference.url ? 'noreferrer' : undefined}><span>{reference.role}</span><strong>{reference.label}</strong><small>{reference.detail}</small></a>)}</div>
    {risk.limitations?.map(line => <p key={line}>{line}</p>)}
  </>;
  return <section className={`risk-evidence ${compact ? 'risk-evidence-compact' : ''}`} aria-label="위험 판단 근거">
    <div className="evidence-heading"><span className="ai-tag">AI</span><div><strong>위험 판단 근거</strong><small>{risk.engine ?? '설명가능 규칙·퍼지 추론'}</small></div><span className="coverage">자료 충족 {risk.coverage ?? 0}%</span></div>
    <div className="prototype-label">시범 정책 · 침수확률/공식 경보 아님</div>
    <p className="evidence-alert-scope">{OFFICIAL_ALERT_NOTICE.scoreScope}</p>
    {!compact && <p className="evidence-reason">{risk.reason}</p>}
    {!compact && <RiskFactorList factors={risk.factors ?? []}/>}
    {!compact && <div className="action-note">{riskActionForDisplay(risk)}</div>}
    <details><summary>요인별 점수·판단 기준 자세히</summary>
      {compact && <p className="evidence-reason">{risk.reason}</p>}
      {compact ? detail : <><p>가중치는 시범 정책이며 실제 자료로 검증 전입니다.</p><div className="basis-list">{risk.references?.map(reference => <a key={reference.id} href={reference.url} target={reference.url ? '_blank' : undefined} rel={reference.url ? 'noreferrer' : undefined}><span>{reference.role}</span><strong>{reference.label}</strong><small>{reference.detail}</small></a>)}</div>{risk.limitations?.map(line => <p key={line}>{line}</p>)}</>}
    </details>
  </section>;
}
