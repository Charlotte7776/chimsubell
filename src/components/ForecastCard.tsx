import React from 'react';
import {CloudRain} from 'lucide-react';
import type {LiveWeather} from '../types';
import { forecastIntensity } from '../domain/rainIntensity';
import { RainIntensityBadge } from './RainIntensityBadge';
import {forecastPresentation} from '../domain/forecastPresentation';

export type ForecastCardProps={weather?:LiveWeather;now?:number;pending?:boolean;offline?:boolean;synthetic?:boolean;syntheticValue?:number;dashboard?:boolean};
export function ForecastCard({weather,dashboard=false,...options}:ForecastCardProps) {
  const view=forecastPresentation(weather,options);
  const intensity=forecastIntensity(weather,{...options,ready:view.ready});
  return <article className={`${dashboard?'desk-metric':'home-forecast-card'} forecast-card metric-tone tone-${intensity.tone}`} data-rain-band={intensity.band} aria-label="다음 1시간 강수예보" aria-busy={options.pending} data-forecast-state={view.state}>
    <div className="forecast-heading"><CloudRain size={17}/><span>다음 1시간 예보</span></div>
    <RainIntensityBadge intensity={intensity} synthetic={options.synthetic} forecast/>
    <strong className="forecast-amount">{view.valueLabel}</strong>
    <div className="forecast-times" aria-label="예보 발표시각과 대상시각">
      <div><span>발표</span>{view.issued?<time dateTime={view.issued.iso}>{view.issued.label}</time>:<span>{options.synthetic?'시연 시각':'발표시각 미확인'}</span>}</div>
      <div><span>대상</span>{view.target?<time dateTime={view.target.iso}>{view.target.label}</time>:<span>{options.synthetic?'시연 대상':'대상시각 미확인'}</span>}</div>
    </div>
    <p className="forecast-notice">{view.notice}</p>
  </article>;
}
