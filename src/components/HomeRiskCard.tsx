import React from 'react';
import { CircleHelp, RefreshCw, TriangleAlert } from 'lucide-react';
import type { AIRiskAnalysis } from '../types';
import type { HomeDisclosure } from '../domain/homePresentation';
import { displayNumber } from './RiskEvidence';
import { riskActionForDisplay, riskStageCaution } from '../domain/riskCommunication';
import { RainObservationTime } from './RainObservationTime';
import type { ObservationTimingOptions } from '../domain/observationTiming';

export function HomeRiskCard({ risk, disclosure, lastUpdated, synthetic = false, rainObservation }: {
  risk: AIRiskAnalysis; disclosure: HomeDisclosure; lastUpdated: string; synthetic?: boolean; rainObservation?: ObservationTimingOptions;
}) {
  const elevated = risk.level === '위험' || risk.level === '경계';
  const stageCaution = riskStageCaution(risk.level);
  return <section className={`home-risk-card ${elevated ? 'risk-elevated' : risk.level === '판단 보류' ? 'risk-pending' : ''}`} data-level={risk.level ?? '판단 보류'} aria-label="현재 위험 판단">
    <div className="home-risk-row">
      <div><p>관측 기반 위험 수준</p><h1>{risk.level ?? '판단 보류'}</h1></div>
      <div className="home-risk-score"><strong>{displayNumber(risk.score, 0)}<small>/100</small></strong><span>참고 지수</span></div>
    </div>
    {stageCaution && <p className="risk-stage-caution">{stageCaution}</p>}
    {rainObservation && <RainObservationTime {...rainObservation} compact/>}
    <div className={`home-data-flags ${disclosure.pending ? 'pending' : ''}`} aria-label="미확인 자료와 판단 범위">
      {disclosure.badges.length ? disclosure.badges.map(label => <span key={label}>{disclosure.pending ? <RefreshCw size={12} className="animate-spin"/> : <CircleHelp size={12}/>} {label}</span>) : <span className="feeds-available">판단 자료 확인</span>}
    </div>
    <div className="home-action-advice"><TriangleAlert size={18}/><div><span>지금 확인할 일</span><p>{disclosure.pending && !elevated ? '자료를 확인하는 동안 공식 재난문자와 현장 통제를 확인하세요.' : riskActionForDisplay(risk)}</p></div></div>
    <p className="home-scope-note">{disclosure.note}</p>
    <div className="home-status-bottom"><span>{synthetic ? '합성 시연 · 공식 경보 아님' : '공공데이터 기반 보조 판단'}</span><span>{disclosure.pending ? '자료 조회 중' : `${synthetic ? '시연 시각' : '화면 조회'} ${lastUpdated}`}</span></div>
  </section>;
}
