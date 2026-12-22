import type { LiveWeather } from '../types';
import { forecastAmountDisplay } from './forecastAmount';
import { forecastPresentation } from './forecastPresentation';
import { observationTime } from './risk';

// KMA forecast terminology, 2025-06-11, p.2. These are rainfall intensity
// labels, not warning issuance, flood probability, or an official colour code.
export const RAIN_TERMS_URL='https://www.weather.go.kr/w/resources/pdf/forecast_terms_list_20250611.pdf';
export type RainIntensity={band:'unknown'|'none'|'light'|'moderate'|'strong'|'very-strong';tone:string;label:string;minimum?:number;range?:boolean};
export function rainIntensity(mm:unknown):RainIntensity {
 if(typeof mm!=='number'||!Number.isFinite(mm)||mm<0)return {band:'unknown',tone:'unknown',label:'강도 미확인'};
 if(mm===0)return {band:'none',tone:'dry',label:'관측 강수 없음',minimum:0};
 if(mm<3)return {band:'light',tone:'light',label:'약한 비',minimum:mm};
 if(mm<15)return {band:'moderate',tone:'moderate',label:'보통 비',minimum:mm};
 if(mm<30)return {band:'strong',tone:'strong',label:'강한 비',minimum:mm};
 return {band:'very-strong',tone:'very-strong',label:'매우 강한 비',minimum:mm};
}
export function forecastIntensity(weather:LiveWeather|undefined,options:{ready:boolean;synthetic?:boolean;syntheticValue?:number}):RainIntensity {
 if(!options.ready)return rainIntensity(undefined);
 if(options.synthetic)return rainIntensity(options.syntheticValue);
 const amount=weather?.forecastAmount;
 if(!forecastAmountDisplay(amount,weather?.expectedRainfall1h).known||!amount)return rainIntensity(undefined);
 if(amount.kind==='none')return {...rainIntensity(0),label:'강수 없음'};
 if(amount.kind==='exact')return rainIntensity(amount.mm);
 if(amount.kind==='less-than')return {...rainIntensity(.5),range:true};
 const low=rainIntensity(amount.minMm),high=rainIntensity(amount.maxMm);
 if(low.band!==high.band)return {band:low.band,tone:low.tone,label:`${low.label}~${high.label}`,minimum:amount.minMm,range:true};
 return {...low,range:true};
}
export type RainNotice={source:'observed'|'forecast';synthetic:boolean;label:string;amount:string;at?:string};
// UI popup freshness policy (65 minutes), not a national warning criterion.
// Never trigger from an expired/missing/future observation, offline data, or
// an uncertain range whose lower bound is below 30 mm in the next hour.
export function rainNotice(weather:LiveWeather|undefined,{now=Date.now(),offline=false,synthetic=false,rain,forecast}:{now?:number;offline?:boolean;synthetic?:boolean;rain?:number;forecast?:number}={}):RainNotice|null {
 if(synthetic){if(rainIntensity(rain).band==='very-strong')return {source:'observed',synthetic:true,label:'매우 강한 비 · 시연',amount:`${rain} mm/h`};if(rainIntensity(forecast).band==='very-strong')return {source:'forecast',synthetic:true,label:'매우 강한 비 예보 · 시연',amount:`${forecast} mm`};return null;}
 if(offline||!weather?.ok)return null;
 const at=observationTime(weather.observedAt);
 if(Number.isFinite(at)&&at<=now&&now-at<=65*60_000&&rainIntensity(weather.currentRainfall).band==='very-strong')return {source:'observed',synthetic:false,label:'매우 강한 비가 관측됐어요',amount:`${weather.currentRainfall} mm/h`,at:weather.observedAt};
 const view=forecastPresentation(weather,{now}),intensity=forecastIntensity(weather,{ready:view.ready});
 if(intensity.band==='very-strong')return {source:'forecast',synthetic:false,label:'매우 강한 비가 예상돼요',amount:view.valueLabel,at:weather.forecastAt??undefined};
 return null;
}
// In-memory only: at most once per area/mode/source during this mounted session.
// Refresh timestamps do not generate another popup; switching regions cannot
// show a dismissed notice as if it belonged to the new location.
export function rainNoticeKey(scope:string,notice:RainNotice){return `${scope}|${notice.synthetic?'demo':'live'}|${notice.source}`;}
