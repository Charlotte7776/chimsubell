import React from 'react';
import { CloudRain } from 'lucide-react';
import { observationTiming, type ObservationTimingOptions } from '../domain/observationTiming';
import { rainIntensity } from '../domain/rainIntensity';
import { RainIntensityBadge } from './RainIntensityBadge';
import { displayNumber } from './RiskEvidence';

export function RainObservationTime({ compact = false, ...options }: ObservationTimingOptions & { compact?: boolean }) {
  const timing = observationTiming(options);
  return <div className={`rain-observation-time ${timing.state}${compact ? ' compact' : ''}`} aria-label="강수 관측시각과 자료 경과시간" title="경과시간은 기기 시각 기준이며 화면 조회 시각과 다릅니다.">
    {timing.dateTime ? <time dateTime={timing.dateTime}>{timing.clockLabel}</time> : <span>{timing.clockLabel}</span>}
    <strong>{timing.ageLabel}</strong>
    {(!compact || timing.state !== 'recent') && <p>{timing.notice}</p>}
    {timing.refreshNote && <small>{timing.refreshNote}</small>}
  </div>;
}

export function HomeRainObservationCard({ value, available, ...options }: ObservationTimingOptions & { value: number; available: boolean }) {
  const timing = observationTiming(options);
  const intensity = rainIntensity(available && timing.timeUsable ? value : undefined);
  return <article className={`home-rain-observation metric-tone tone-${intensity.tone}`} data-rain-band={intensity.band} aria-label="강수 관측값" aria-busy={options.pending}>
    <span><CloudRain size={22}/>관측 강수</span><RainIntensityBadge intensity={intensity} synthetic={options.synthetic}/>
    <strong>{displayNumber(available && timing.timeUsable ? value : null)}<small>mm/h</small></strong>
    {!options.synthetic && <p>{options.pending ? available && timing.timeUsable ? '관측 갱신 중 · 이전 값' : '관측 조회 중' : available && timing.timeUsable ? '기상청 관측' : '유효 관측 미확인'}</p>}
    <RainObservationTime {...options} compact/>
  </article>;
}
