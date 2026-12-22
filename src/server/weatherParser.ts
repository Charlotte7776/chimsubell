import {observationTime} from '../domain/risk';
import type {ForecastAmount} from '../domain/forecastAmount';
type Row=Record<string,unknown>;
type Base={baseDate:string;baseTime:string};

export function parseRainfall(value:unknown):number|null {
  if(typeof value==='number')return Number.isFinite(value)&&value>=0?value:null;
  const text=String(value??'').trim();
  if(/^강수\s*없음$/.test(text))return 0;
  if(/^\d+(?:\.\d+)?\s*mm\s*미만$/.test(text))return Number.parseFloat(text)===1?0.5:null;
  if(!/^\d+(?:\.\d+)?(?:\s*[~～]\s*\d+(?:\.\d+)?)?\s*(?:mm)?$/.test(text))return null;
  const values=text.match(/\d+(?:\.\d+)?/g)!.map(Number);
  return values.every(Number.isFinite)?Math.max(...values):null;
}
const items=(payload:any):Row[]=>String(payload?.response?.header?.resultCode)==='00'&&Array.isArray(payload?.response?.body?.items?.item)?payload.response.body.items.item:[];
const finiteValue=(value:unknown)=>value!==undefined&&value!==null&&String(value).trim()!==''&&Number.isFinite(Number(value))?Number(value):undefined;
export function parseForecastAmount(value:unknown):ForecastAmount|undefined {
  const calculated=parseRainfall(value);if(calculated===null)return undefined;
  const text=String(value).trim();
  if(/^강수\s*없음$/.test(text))return {kind:'none'};
  if(/^1(?:\.0+)?\s*mm\s*미만$/.test(text))return {kind:'less-than',mm:1};
  const range=/^(\d+(?:\.\d+)?)\s*[~～]\s*(\d+(?:\.\d+)?)\s*(?:mm)?$/.exec(text);
  if(range){const minMm=Number(range[1]),maxMm=Number(range[2]);return minMm<=maxMm?{kind:'range',minMm,maxMm}:undefined;}
  return {kind:'exact',mm:calculated};
}
export function parseKmaWeather(nowcast:any,forecast:any,forecastBase:Base,now=Date.now()) {
  const rows=items(nowcast),rainRows=rows.filter(row=>row?.category==='RN1');
  if(rainRows.length!==1)throw new Error('기상청 강수 관측값이 없거나 중복되어 확인을 보류합니다.');
  const rain=rainRows[0],currentRainfall=parseRainfall(rain.obsrValue);
  const observedTime=observationTime(String(rain.baseDate??'')+String(rain.baseTime??''));
  if(currentRainfall===null||!Number.isFinite(observedTime))throw new Error('기상청 강수 관측값 또는 원본 시각이 유효하지 않습니다.');
  // Keep the actual RN1 row's time, never replace a delayed response with the
  // time requested by the client or the time the HTTP response arrived.
  const observedAt=new Date(observedTime).toISOString();
  const categories=Object.fromEntries(rows.filter(row=>row&&typeof row==='object').map(row=>[row.category,row.obsrValue]));
  return {source:'기상청 단기예보 조회서비스',observedAt,currentRainfall,
    ...parseKmaForecast(forecast,forecastBase,now),
    temperature:finiteValue(categories.T1H),humidity:finiteValue(categories.REH),windSpeed:finiteValue(categories.WSD)};
}
export function parseKmaForecast(forecast:any,_forecastBase:Base,now=Date.now()) {
  const forecastRows=items(forecast).filter(row=>row?.category==='RN1');
  // Publication time must come from provider rows, never the requested base time.
  const issuedTimes=new Set(forecastRows.map(row=>observationTime(String(row.baseDate??'')+String(row.baseTime??''))));
  const issuedAt=issuedTimes.size===1&&Number.isFinite([...issuedTimes][0])?[...issuedTimes][0]:NaN;
  const times=new Set<number>();let duplicate=false;
  const hourly=forecastRows.map(row=>{const amount=parseForecastAmount(row.fcstValue);return {time:observationTime(String(row.fcstDate??'')+String(row.fcstTime??'')),rainfall:amount?parseRainfall(row.fcstValue):null,amount};})
    .filter(row=>Number.isFinite(row.time)&&row.time>now).sort((a,b)=>a.time-b.time).filter(row=>{if(times.has(row.time)){duplicate=true;return false;}times.add(row.time);return true;});
  const usableHourly=!duplicate&&Number.isFinite(issuedAt)&&issuedAt<=now?hourly.slice(0,6).map(row=>({at:new Date(row.time).toISOString(),rainfall:row.rainfall,amount:row.amount})):[];
  const next=usableHourly[0];
  return {
    forecastAt:next?.at??null,forecastIssuedAt:Number.isFinite(issuedAt)?new Date(issuedAt).toISOString():null,
    expectedRainfall1h:next?.rainfall??null,forecastAmount:next?.amount,hourly:usableHourly,
    ...(!next||next.rainfall===null?{message:'강수 관측은 수신했으나 유효한 다음 1시간 예보는 미확인입니다.'}:{}),
  };
}
