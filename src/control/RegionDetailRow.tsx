import React from 'react';
import {AlertTriangle,ArrowRight,Building2,ChevronRight} from 'lucide-react';
import {nonWeatherClosure} from '../domain/risk';
// 11-01 실데이터·시연 지역 상황판 공통 아래 줄: 주변 위험정보 + 가까운 대피시설. 문구는 한 줄로 줄였다.
// 11-24 개선안 6: 위험정보가 0건·미확인이면 큰 빈 카드 대신 한 줄 띠로 줄이고, 대피시설 카드가 줄 전체를 쓴다.
type Zone={id:string;name:string;type?:string;description?:string;lat?:number;lng?:number};
type Shelter={id:string;name:string;distance?:number;capacity?:number;status?:string};
export function RegionDetailRow({zones:all,shelters,synthetic,zonesReady=true,onZone,onShelter,onAllShelters}:{zones:Zone[];shelters:Shelter[];synthetic:boolean;zonesReady?:boolean;onZone?:(z:Zone)=>void;onShelter?:(s:Shelter)=>void;onAllShelters:()=>void}){
 // 11-24 공사·행사·집회 통제는 침수 위험정보 건수에서 빼고 회색 '공사 통제'로 뒤에 붙인다.
 const works=all.filter(z=>nonWeatherClosure(z)),zones=[...all.filter(z=>!nonWeatherClosure(z)),...works];
 const floodCount=zones.length-works.length;
 const empty=!zones.length;
 return <div className="region-detail-row" data-zones-empty={empty||undefined}>
  {empty?<p className="desk-card region-detail-zero"><AlertTriangle size={16}/><b>주변 위험정보 {zonesReady?'0건':'미확인'}</b><span>{zonesReady?'수신된 주변 위험정보 0건 · 안전을 뜻하지 않음':'도로 위험정보 미확인'}</span><small>{synthetic?'가상 위험 지점':'UTIC·검토 제보·통제 자료'}</small></p>
  :<section className="desk-card region-detail-card"><header><h2><AlertTriangle size={18}/>주변 위험정보 <b>{zonesReady?`${floodCount}건`:'미확인'}</b>{works.length>0&&<small className="region-detail-works">침수 무관 통제 {works.length}건 별도</small>}</h2><small>{synthetic?'가상 위험 지점':'UTIC·검토 제보·통제 자료'}</small></header>
   <ul>{zones.slice(0,5).map(z=>{const w=nonWeatherClosure(z);return <li key={z.id}><button onClick={()=>onZone?.(z)}><span className={'region-detail-tag'+(w?' works':'')}>{w?'침수 무관 통제':z.type??'위험'}</span><strong>{z.name}</strong><ChevronRight size={15}/></button></li>;})}</ul></section>}
  <section className="desk-card region-detail-card"><header><h2><Building2 size={18}/>가까운 대피시설 <b>{shelters.length}곳</b></h2><small>{synthetic?'가상 시설':'등록 명단 · 개방·빈자리 별도 확인'}</small></header>
   {shelters.length?<ul>{shelters.slice(0,4).map(s=><li key={s.id}><button onClick={()=>onShelter?.(s)}><span className="region-detail-tag facility">{Number.isFinite(s.distance)?`${Number(s.distance).toFixed(1)} km`:'시설'}</span><strong>{s.name}</strong><ChevronRight size={15}/></button></li>)}</ul>:<p className="region-detail-empty">시설 목록 미확인</p>}
   <button className="region-detail-more" onClick={onAllShelters}>전체 시설 보기 <ArrowRight size={15}/></button></section>
 </div>;
}
