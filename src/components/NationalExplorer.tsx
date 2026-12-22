import React,{useEffect,useRef,useState} from 'react';
import {NationalRegionPicker} from './NationalRegionPicker';
import {forecastAmountDisplay} from '../domain/forecastAmount';
import {nationalDisplayState} from '../domain/nationalFreshness';
import {parseNationalResult} from '../domain/nationalResult';
import {NationalFacilityCard} from './NationalFacilityCard';
import {ALERT_FEED_CLIENT_TTL_MS} from '../domain/officialAlertFeed';
import type {NationalService} from '../server/nationalService';
type Result=Awaited<ReturnType<NationalService['read']>>;
const labels:Record<string,string>={received:'정상 수신',stale:'오래됨',unlinked:'미연계',error:'수신 실패',empty:'자료 없음',partial:'일부 수신'};
const when=(s?:string|null)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST':'시각 미확인';
export function NationalExplorer(){
 const [result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(Date.now());const request=useRef<AbortController|null>(null);
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine!==false);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),30000);return()=>{clearInterval(t);request.current?.abort();};},[]);
 useEffect(()=>{const off=()=>{request.current?.abort();request.current=null;setBusy(false);setOnline(false);setError('오프라인 · 이전 수신 결과이며 최신 상태를 확인할 수 없습니다.');};const on=()=>{setOnline(true);setResult(null);setError('연결 복구 · 선택 지역을 다시 조회해 주세요.');};window.addEventListener('offline',off);window.addEventListener('online',on);return()=>{window.removeEventListener('offline',off);window.removeEventListener('online',on);};},[]);
 const load=async(code:string)=>{if(!online){setError('오프라인 · 연결을 복구한 뒤 다시 조회해 주세요.');return;}request.current?.abort();const controller=new AbortController();request.current=controller;setResult(null);setError('');setBusy(true);const timer=setTimeout(()=>controller.abort(),35000);
 try{const r=await fetch('/api/national/region?code='+encodeURIComponent(code),{signal:controller.signal});if(!r.ok)throw Error();const value=parseNationalResult(await r.json(),code);if(request.current===controller)setResult(value);}
 catch{if(request.current===controller)setError('조회하지 못했습니다. 자료 없음이나 안전으로 판단하지 않습니다.');}finally{clearTimeout(timer);if(request.current===controller)setBusy(false);}};
 const w=result?.weather.data;const age=w?.observedAt?Math.floor((now-Date.parse(w.observedAt))/60000):null;
 const facilityFetchedAt=result&&'fetchedAt' in result.shelters?result.shelters.fetchedAt:'';
 const weatherFresh=online&&!!result&&nationalDisplayState(result.weather.state,w?.observedAt,90*60000,now)==='received';
 const forecastFresh=weatherFresh&&!!w?.forecastAt&&Date.parse(w.forecastAt)>now&&nationalDisplayState('received',w.forecastIssuedAt||undefined,90*60000,now)==='received';
 const stateLabel=(state:string,at:string|undefined,ttl:number)=>online?labels[nationalDisplayState(state,at,ttl,now)]:'오프라인 · 최신 미확인';
 return <section className="national-data-status national-explorer" aria-label="전국 기상·재난문자·대피시설 조회"><h2>전국 지역 자료 조회</h2><p>지역을 선택할 때만 조회합니다. 전국 일괄 호출·자동 반복 호출은 하지 않습니다.</p><p>이 도구는 아래 자료만 별도로 조회합니다. 첫 화면·지도의 조회 위치는 ‘조회 위치 변경’에서 선택하세요.</p><NationalRegionPicker onSelect={r=>{void load(r.code);}}/>
 <div role="status" aria-live="polite">{busy?'선택 지역 조회 중…':error}</div>{result&&<><h3>조회 결과 · {result.region.name}</h3><p>{result.warning}</p><h4>기상 · {stateLabel(result.weather.state,w?.observedAt,90*60000)}</h4><p>{result.weather.message}</p>{w&&<><p>시간 강수: {weatherFresh&&w.currentRainfall!==undefined?`${w.currentRainfall} mm`:'현재값 표시 보류'} · 관측 {when(w.observedAt)} · {age!==null&&age>=0?`${age}분 전`:'시각 확인 필요'}</p><p>예보 {forecastFresh?forecastAmountDisplay(w.forecastAmount,w.expectedRainfall1h).label:'현재 예보 표시 보류'} · 발표 {when(w.forecastIssuedAt)} · 대상 {when(w.forecastAt)}</p>{!forecastFresh&&<p>예보 시각이 오래됐거나 유효성을 확인하지 못했습니다. 현재 예보로 판단하지 마세요.</p>}</>}
 <h4>재난문자 · {stateLabel(result.alerts.state,result.alerts.fetchedAt,ALERT_FEED_CLIENT_TTL_MS)}</h4><p>{result.alerts.message}</p><p>수신 {when(result.alerts.fetchedAt)}</p><ul>{result.alerts.items.map(m=><li key={m.id}>{when(m.issuedAt)} · {m.text}</li>)}</ul>
 <h4>임시주거시설 · {stateLabel(result.shelters.state,'fetchedAt' in result.shelters?result.shelters.fetchedAt:undefined,86400000)}</h4><p>{result.shelters.message}</p>{'matchedCount' in result.shelters&&<><p>{result.shelters.scope} {result.shelters.matchedCount.toLocaleString()}곳 · 최대 30곳 표시 · 시설자료 수신 {when(result.shelters.fetchedAt)}</p><p>전체 원본 중 지역 연결 보류 {result.shelters.unmappedNationalCount.toLocaleString()}건 · 시·도만 확인되고 시·군·구 보류 {result.shelters.districtHeldCount.toLocaleString()}건 · 좌표 형식 제외 {result.shelters.invalidCount}건. 해당 지역의 전체 시설 목록이라고 단정할 수 없습니다.</p><ul className="national-facility-list">{result.shelters.items.map(s=><li key={s.id}><NationalFacilityCard item={s} fetchedAt={facilityFetchedAt}/></li>)}</ul></>}
 <small>자료 수신 성공은 침수 정확도나 대피 경로 안전성 검증이 아닙니다.</small></>}</section>;
}
