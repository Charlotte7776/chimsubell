import React,{useEffect,useState} from 'react';
import {Waves,CloudRain,MessageSquareWarning,Users,Cctv,RefreshCw} from 'lucide-react';
import type {ShelterContext} from '../domain/shelterContext';
// 11-20 A. 대피소 주변 상황 카드. 한 줄 요약(위험·주의·평소) + 근거 칩. 규칙 요약이고 담당자 참고용이다.
const clock=(iso:string)=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'}):'';};
export function ShelterContextView({context,synthetic}:{context:ShelterContext;synthetic?:boolean}){
 const c=context,r=c.river,rn=c.rain,ap=c.alertPlaces[0];
 return <div className="shelter-context" data-tone={c.tone}>
  <p className="shelter-context-line"><b>{c.tone}</b><span>{c.line}</span>{synthetic&&<em>가상</em>}</p>
  <ul className="shelter-context-chips">
   <li data-hit={!!r&&['관심','주의','경계','위험'].includes(r.status)}><Waves size={14}/>{r?<>{r.name} <b>{r.status}</b> {r.level.toFixed(2)}m{r.change10m!==null&&<> · 10분 {r.change10m>=0?'+':''}{r.change10m.toFixed(2)}m</>}{r.distanceKm!==null&&<> · {r.distanceKm}km</>}{!r.sameBasin&&<small> 다른 유역일 수 있음</small>}</>:'하천 자료 없음'}</li>
   <li data-hit={!!rn&&Math.max(rn.now,rn.next1h??0)>=30}><CloudRain size={14}/>{rn?<>지금 <b>{rn.now}mm</b>{rn.next1h!==null&&<> · 1시간 예보 {rn.next1h}mm</>}</>:'강수 자료 없음'}</li>
   <li data-hit={!!ap}><MessageSquareWarning size={14}/>{ap?<>문자 속 <b>{ap.name}</b> {ap.action} · {ap.distanceKm}km{c.alertPlaces.length>1&&<> 외 {c.alertPlaces.length-1}곳</>}</>:'2km 안 문자 속 통제 장소 없음'}</li>
   <li data-hit={c.reports.count>=2}><Users size={14}/>{c.reports.count?<>1km 안 제보 <b>{c.reports.count}건</b>{c.reports.nearestM!==null&&<> · 가장 가까운 {c.reports.nearestM}m</>}</>:'1km 안 제보 없음'}</li>
   {c.cctv.enabled&&<li><Cctv size={14}/>{c.cctv.count?<>도로 CCTV {c.cctv.count}대 · {c.cctv.nearest} {c.cctv.nearestKm}km</>:'1km 안 도로 CCTV 없음 · 전화 확인'}</li>}
  </ul>
  <small className="shelter-context-foot">{clock(c.checkedAt)} 기준 · 규칙 요약(참고) · 상태 확정은 아래 버튼</small>
 </div>;
}
export function ShelterContextCard({lat,lng}:{lat:number;lng:number}){
 const [context,setContext]=useState<ShelterContext|null>(null),[state,setState]=useState<'loading'|'ready'|'error'>('loading');
 const load=()=>{setState('loading');fetch(`/api/shelter-context?lat=${lat}&lng=${lng}`,{cache:'no-store',signal:AbortSignal.timeout(25000)}).then(r=>r.ok?r.json():Promise.reject()).then(v=>{if(!v?.context)throw Error();setContext(v.context);setState('ready');}).catch(()=>setState('error'));};
 useEffect(()=>{load();const t=setInterval(load,5*60_000);return()=>clearInterval(t);},[lat,lng]); // eslint-disable-line react-hooks/exhaustive-deps
 if(state==='loading'&&!context)return <p className="shelter-context-wait"><RefreshCw size={14} className="animate-spin"/>주변 상황 확인 중</p>;
 if(!context)return <p className="shelter-context-wait">주변 상황을 받지 못했습니다 · <button type="button" onClick={load}>다시</button></p>;
 return <ShelterContextView context={context}/>;
}
