import React,{useContext} from 'react';
import {AppContext} from '../AppContext';
import {CloudRain,Waves} from 'lucide-react';
import type {LiveWeather} from '../types';
import {observationTiming,type ObservationTimingOptions} from '../domain/observationTiming';
import {forecastPresentation} from '../domain/forecastPresentation';
import {rainIntensity,forecastIntensity} from '../domain/rainIntensity';
import {displayNumber} from './RiskEvidence';
import {ForecastIcon} from './TrafficLight';

/** Compact presentation uses the same validity and category rules as full cards. */
export function ObservationSummary({rain,rainAvailable,river,riverLabel,weather,forecast,...options}:ObservationTimingOptions&{
 rain:number;rainAvailable:boolean;river:number|null;riverLabel:string;weather?:LiveWeather;forecast?:number;
}){
 // 11-24 과거 사건 재현이면 '합성 시연값' 대신 당시 기록 시각을 보여 준다.
 const app=useContext(AppContext),past=app?.demoState.startsWith('과거 사건')?`과거 기록 · ${app.mockData.lastUpdated} · 강수 = 인근 관측소 직전 1시간 · 예보 칸 = 다음 1시간 실측(당시 예보 미보존)`:undefined;
 const timing=observationTiming(options),rainValue=rainAvailable&&timing.timeUsable?rain:null;
 const rainBand=rainIntensity(rainValue),prediction=forecastPresentation(weather,{...options,syntheticValue:forecast});
 const forecastBand=forecastIntensity(weather,{...options,ready:prediction.ready,syntheticValue:forecast});
 return <section className="observation-summary" aria-label="핵심 관측지표 요약">
  <div className={`observation-line tone-${rainBand.tone}`} aria-label="관측 강수">
   <span className="observation-name"><CloudRain size={19}/>현재 비</span><strong>{displayNumber(rainValue)}<small aria-hidden="true">mm/h</small><span className="sr-only">시간당 밀리미터</span></strong><span className="observation-band">{rainBand.label}</span>
  </div>
  <div className={`observation-line tone-${forecastBand.tone}`} aria-label="다음 1시간 강수예보">
   <span className="observation-name"><ForecastIcon size={19}/>1시간 예보</span><strong className={'observation-forecast-value'+(prediction.valueLabel.length>8?' is-range':'')}>{prediction.valueLabel}</strong><span className="observation-band">{prediction.ready?`${forecastBand.label} 예상`:'예보 미확인'}</span>
  </div>
  <div className="observation-line tone-river" aria-label="하천수위">
   <span className="observation-name"><Waves size={19}/>하천수위</span><strong>{displayNumber(river)}<small aria-hidden="true">m</small><span className="sr-only">미터</span></strong><span className="observation-band">{riverLabel}</span>
  </div>
  <p className="observation-summary-time">{options.synthetic?(past??'합성 시연값 · 실제 관측·예보 시각 없음'):<>{timing.clockLabel} · {timing.ageLabel}{options.pending?' · 갱신 중':''}{options.offline?' · 오프라인':''}<br/>{prediction.ready?`예보 대상 ${prediction.target?.label}`:prediction.notice}</>}</p>
 </section>;
}
