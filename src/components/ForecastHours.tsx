import React from 'react';
import type {LiveWeather} from '../types';
import {forecastAmountDisplay} from '../domain/forecastAmount';
import {forecastClock} from '../domain/forecastPresentation';
import {observationTime,isFresh,RISK_POLICY} from '../domain/risk';

export function ForecastHours({weather,now=Date.now(),synthetic=false,offline=false}:{weather?:LiveWeather;now?:number;synthetic?:boolean;offline?:boolean}) {
  const issued=forecastClock(weather?.forecastIssuedAt);
  const issuedMs=observationTime(weather?.forecastIssuedAt??undefined);
  const validIssue=!synthetic&&!offline&&weather?.ok&&issuedMs<=now&&isFresh(weather?.forecastIssuedAt??undefined,RISK_POLICY.maxWeatherAgeMinutes,now);
  const hours=validIssue?(weather?.hourly??[]).filter(h=>{const ms=observationTime(h.at);return ms>now&&ms>issuedMs&&ms<=now+6*3600000;}).slice(0,6).map(h=>({...h,display:forecastAmountDisplay(h.amount,h.rainfall)})):[];
  const maxRain=Math.max(10,...hours.filter(h=>h.display.exact).map(h=>h.rainfall??0));
  return <>
    <p className="desk-forecast-publication">발표 {synthetic?'합성 시연':issued?<time dateTime={issued.iso}>{issued.label}</time>:'시각 미확인'} · 아래 시각은 예보 대상(KST)<br/>범주형 예보는 수치 막대를 표시하지 않습니다.</p>
    <div className="desk-forecast-hours">{hours.length?hours.map(h=><div key={h.at}><time dateTime={forecastClock(h.at)!.iso}>{forecastClock(h.at)!.label}</time><div className="desk-rain-column">{h.display.known&&h.display.exact?<i style={{height:`${Math.max(0,h.rainfall??0)/maxRain*100}%`}}/>:<span>{h.display.categorical?'범주':'미확인'}</span>}</div><strong>{h.display.label}</strong></div>):<p className="empty-state">{synthetic?'합성 시연에서는 실제 시간대별 예보를 표시하지 않습니다.':offline?'오프라인 · 최신 예보 확인 보류':'유효한 발표·대상 시각의 시간대별 예보를 기다리고 있습니다.'}</p>}</div>
  </>;
}
