import type {LiveWeather} from '../types';
import {forecastAmountDisplay} from './forecastAmount';
import {observationTime,isFresh,RISK_POLICY,usableForecast} from './risk';

export function forecastClock(value:string|null|undefined) {
  const time=observationTime(value??undefined);if(!Number.isFinite(time))return undefined;
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(time).map(p=>[p.type,p.value]));
  return {iso:new Date(time).toISOString(),label:`${parts.month}/${parts.day} ${parts.hour}:${parts.minute} KST`};
}
export function forecastPresentation(weather:LiveWeather|undefined,{now=Date.now(),pending=false,offline=false,synthetic=false,syntheticValue}:{now?:number;pending?:boolean;offline?:boolean;synthetic?:boolean;syntheticValue?:number}={}) {
  if(synthetic)return {state:'synthetic',valueLabel:Number.isFinite(syntheticValue)?`${syntheticValue} mm`:'—',issued:undefined,target:undefined,notice:'합성 시연 · 실제 발표·대상 시각이 아닙니다.',ready:true};
  const issued=forecastClock(weather?.forecastIssuedAt),target=forecastClock(weather?.forecastAt),amount=forecastAmountDisplay(weather?.forecastAmount,weather?.expectedRainfall1h);
  let state='ready',notice=amount.categorical?'범주형 예보 · 정확한 수치가 아닙니다.':'예보값이며 실제 관측량이 아닙니다.';
  const issuedMs=observationTime(weather?.forecastIssuedAt??undefined),targetMs=observationTime(weather?.forecastAt??undefined);
  if(offline){state='offline';notice='오프라인 · 최신 예보 확인 보류';}
  else if(!weather?.ok){state=pending?'waiting':'unavailable';notice=pending?'예보 응답을 기다리고 있습니다.':'유효 예보 미확인';}
  else if(!issued||!target){state='unknown-time';notice='발표·대상 시각 확인 전 표시 보류';}
  else if(issuedMs>now){state='future-issue';notice='미래 발표시각 · 시각 확인 필요';}
  else if(targetMs<=issuedMs){state='invalid-order';notice='발표·대상 시각 순서 확인 필요';}
  else if(targetMs<=now){state='target-passed';notice='예보 대상 시각 지남 · 새 예보 확인 필요';}
  else if(targetMs>now+65*60000){state='outside-hour';notice='다음 1시간 범위 밖 · 표시 보류';}
  else if(!isFresh(weather.forecastIssuedAt??undefined,RISK_POLICY.maxWeatherAgeMinutes,now)){state='old-issue';notice='오래된 발표 · 최신 예보 확인 필요';}
  else if(!usableForecast(weather,now)){state='unavailable';notice='유효 예보 미확인';}
  else if(!amount.known){state='unknown-amount';notice='원문 범주 미확인 · 환산값을 예보량으로 표시하지 않습니다.';}
  if(state==='ready'&&pending)notice+=' 갱신 중 · 원래 발표·대상 시각 유지';
  return {state,valueLabel:state==='ready'?amount.label:'—',issued,target,notice,ready:state==='ready'};
}
