// 11-11 시설 연계: 사건 상세 안의 "인근 지하차도·지하주차장 통제 확인" 아코디언.
// 확인 결과는 처리 이력 메모('시설 확인 · …')로 남겨 일지·일일 보고에 그대로 이어진다.
import React,{useEffect,useState} from 'react';
import {Building2,CircleCheck,TriangleAlert} from 'lucide-react';
import {FACILITY_LIMITS,FACILITY_STEPS,facilityResults,type FacilityChecks,type FacilityKind} from '../domain/facilityChecks';
import type {Incident} from '../domain/incidentRules';

const RESULTS=['통제 확인됨','이상 없음','연락 안 됨'] as const;
export function FacilityCheckPanel({incident,load,record,busy,demo}:{incident:Incident;load?:()=>Promise<FacilityChecks>;record:(item:{kind:FacilityKind;name:string},result:string)=>void;busy:boolean;demo?:FacilityChecks}){
 const [data,setData]=useState<FacilityChecks|null>(demo??null),[error,setError]=useState(''),[open,setOpen]=useState(incident.state==='new'||incident.state==='checking');
 useEffect(()=>{setData(demo??null);setError('');setOpen(incident.state==='new'||incident.state==='checking');},[incident.id]);
 useEffect(()=>{if(!open||data||!load)return;let live=true;load().then(v=>{if(live)setData(v);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'시설 후보를 불러오지 못했습니다.');});return()=>{live=false;};},[open,incident.id,data]);
 const done=facilityResults(incident);
 const generic=(data?.steps??FACILITY_STEPS).map(s=>({kind:s.kind,name:'관내 일반 확인',id:`${s.kind}:관내일반확인`,text:s.text,lesson:s.lesson}));
 const items=data?.items??[];const checked=[...items.map(i=>i.id),...generic.map(g=>g.id)].filter(id=>done[id]).length;
 return <details className="facility-checks ui-accordion" open={open} onToggle={e=>setOpen((e.target as HTMLDetailsElement).open)}>
  <summary><Building2 size={14}/><strong>인근 지하차도·지하주차장 통제 확인</strong> <small>{data?`${items.length}곳 후보 · 확인 기록 ${checked}건`:'펼치면 주변 시설을 찾습니다'}</small></summary>
  {error&&<p className="facility-error"><TriangleAlert size={14}/>{error} · 아래 일반 확인 항목은 그대로 기록할 수 있습니다.</p>}
  {!data&&!error&&<ul className="incident-skeleton" aria-hidden="true"><li><span/><span/></li></ul>}
  {data&&<p className="facility-basis">{data.center?`${data.center.label} 기준 반경 지하차도 2 km · 지하주차장 700 m`:data.region?`${data.region} 이름으로 검색(사건 위치 미특정)`:'사건 위치·지역을 특정하지 못했습니다'}</p>}
  <ul className="facility-list">
   {items.map(i=>{const r=done[i.id];return <li key={i.id} data-kind={i.kind} data-done={!!r}>
    <div><b>{i.kind}</b> <strong>{i.name}</strong>{i.distanceM!==undefined&&<small> · {i.distanceM<1000?`${i.distanceM} m`:`${(i.distanceM/1000).toFixed(1)} km`}</small>}<small> · {i.source==='official'?'공식 목록(data.go.kr)':'지도 검색'}</small>{i.address&&<span className="facility-address">{i.address}</span>}</div>
    {r?<span className="facility-done"><CircleCheck size={14}/>{r.result} · {r.actor}</span>:<span className="facility-actions">{RESULTS.map(x=><button key={x} type="button" disabled={busy} onClick={()=>record(i,x)}>{x}</button>)}</span>}
   </li>;})}
   {data&&!items.length&&<li className="facility-none">주변에서 찾은 시설 후보가 없습니다. 없다는 뜻이 아니라 검색에 안 잡힌 것입니다.</li>}
   {generic.map(g=>{const r=done[g.id];return <li key={g.id} className="facility-generic" data-kind={g.kind} data-done={!!r}>
    <div><b>{g.kind}</b> <strong>{g.text}</strong><span className="facility-lesson">교훈: {g.lesson}</span></div>
    {r?<span className="facility-done"><CircleCheck size={14}/>{r.result} · {r.actor}</span>:<span className="facility-actions">{RESULTS.map(x=><button key={x} type="button" disabled={busy} onClick={()=>record(g,x)}>{x}</button>)}</span>}
   </li>;})}
  </ul>
  <small className="facility-limit">{data?.limits??FACILITY_LIMITS} 버튼을 누르면 처리 이력에 메모로 남습니다(상태는 바뀌지 않음).</small>
 </details>;
}
