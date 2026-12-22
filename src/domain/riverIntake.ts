// 11-11 하천 실시간 자동 접수(관제 사건 보드용). 홍수통제소 전국 수위(10분)와 관측소별 공식 기준수위, 홍수특보 발령 목록.
// 이것은 "그 관측소가 기준 수위에 닿았다"는 사실만 사건으로 올린다. 특정 위치의 침수·통행 위험 판정이 아니며,
// 시민 화면 하천 점수(관측소 유역 검증이 필요한 riverCandidates/verifyBasin 경로)는 바꾸지 않는다.
import type {IncidentCandidate,IncidentSeverity} from './incidentRules';
import {riverCoordinate,riverNumber,riverObservationTime} from './riverVerification';

type Row=Record<string,unknown>;
export const RIVER_INTAKE_SOURCE_URL='https://www.hrfco.go.kr/web/openapiPage/reference.do';
export const RIVER_STALE_MS=90*60_000;
// 홍수통제소 기준수위: attwl 관심 · wrnwl 주의보 · almwl 경보 · srswl 심각. 사건은 주의보 수위부터 올린다(관심 수위는 평시에도 잦다).
const LEVELS=[{field:'srswl',label:'심각 수위',severity:'high'},{field:'almwl',label:'홍수경보 수위',severity:'high'},{field:'wrnwl',label:'홍수주의보 수위',severity:'medium'}] as const;
const kst=(iso:string)=>{const d=new Date(Date.parse(iso)+9*3600_000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
const kstDay=(iso:string)=>new Date(Date.parse(iso)+9*3600_000).toISOString().slice(0,10);
const str=(v:unknown)=>typeof v==='string'?v.trim():typeof v==='number'?String(v):'';

export interface RiverGaugeReading{stationId:string;stationName:string;address:string;lat:number|null;lng:number|null;observedAt:string;waterLevel:number;level:string;threshold:number;severity:IncidentSeverity}
// 관측소 메타(info)와 10분 수위(list)를 같은 관측소 코드로 맞춘다. 결측·이상값·오래된 값·기준수위 순서가 틀린 관측소는 버린다.
export function gaugeReadings(info:ReadonlyArray<Row>,observations:ReadonlyArray<Row>,now:number):RiverGaugeReading[]{
 const meta=new Map(info.map(r=>[str(r.wlobscd),r]));const out:RiverGaugeReading[]=[];const seen=new Set<string>();
 for(const o of observations){
  const id=str(o.wlobscd);if(!/^\d{7}$/.test(id)||seen.has(id))continue;seen.add(id);
  const m=meta.get(id),wl=riverNumber(o.wl),at=riverObservationTime(o.ymdhm);
  if(!m||wl===null||wl<-30||wl>100||!at)continue;const t=Date.parse(at);if(!Number.isFinite(t)||t>now+5*60_000||now-t>RIVER_STALE_MS)continue;
  const th=Object.fromEntries(LEVELS.map(l=>[l.field,riverNumber(m[l.field])])) as Record<string,number|null>;
  const ordered=[th.wrnwl,th.almwl,th.srswl].filter((n):n is number=>n!==null&&n>0);
  if(ordered.some((n,i)=>i>0&&n<ordered[i-1]))continue;
  const hit=LEVELS.find(l=>{const v=th[l.field];return v!==null&&v>0&&wl>=v;});if(!hit)continue;
  out.push({stationId:id,stationName:str(m.obsnm)||id,address:str(m.addr),lat:riverCoordinate(m.lat),lng:riverCoordinate(m.lon),observedAt:at,waterLevel:wl,level:hit.label,threshold:th[hit.field]!,severity:hit.severity});
 }
 return out;
}
// 같은 관측소·같은 단계는 하루 한 건(10분마다 새 사건이 생기지 않게).
export function riverGaugeCandidates(readings:ReadonlyArray<RiverGaugeReading>):IncidentCandidate[]{
 return readings.map(r=>({key:`river:gauge:${r.stationId}:${r.level}:${kstDay(r.observedAt)}`,source:'river' as const,severity:r.severity,
  title:`${r.stationName} ${r.level} 도달 (${r.waterLevel} m)`,regionName:r.address||r.stationName,
  evidence:`홍수통제소 10분 수위 ${r.waterLevel} m ≥ 공식 ${r.level} ${r.threshold} m · 관측 ${kst(r.observedAt)} KST · 관측소 기준 사실이며 주변 위치의 침수 판정 아님`,observedAt:r.observedAt,synthetic:false}));
}

export interface FloodForecast{id:string;level:'홍수주의보'|'홍수경보';stationId?:string;stationName:string;riverName:string;issuedAt:string;text:string}
// 홍수특보 발령 목록(fldfct). 필드 이름이 문서마다 조금씩 달라 값의 모양으로 읽는다. 해제·정보성 발표는 접수하지 않는다.
export function floodForecasts(rows:ReadonlyArray<Row>):FloodForecast[]{
 const out:FloodForecast[]=[];
 for(const r of rows){
  const values=Object.values(r).map(str).filter(Boolean),all=values.join(' ');
  const level=/홍수경보/.test(all)?'홍수경보':/홍수주의보/.test(all)?'홍수주의보':null;
  if(!level||/해제/.test(all))continue;
  const time=[r.ancdt,r.fcdt,r.ymdhm,...values].map(v=>riverObservationTime(str(v))).find(Boolean);if(!time)continue;
  const stationId=[r.wlobscd,r.obscd].map(str).find(v=>/^\d{7}$/.test(v));
  const stationName=str(r.obsnm)||str(r.fcstnm)||str(r.ancpnt)||'관측소 미확인',riverName=str(r.rvrnm)||str(r.rvnm)||'';
  out.push({id:`${stationId??stationName}:${time}`,level,stationId,stationName,riverName,issuedAt:time,text:all.slice(0,300)});
 }
 return out;
}
export function floodForecastCandidates(items:ReadonlyArray<FloodForecast>):IncidentCandidate[]{
 return items.map(f=>({key:`river:fldfct:${f.id}`,source:'river' as const,severity:(f.level==='홍수경보'?'high':'medium') as IncidentSeverity,
  title:`${f.riverName?f.riverName+' ':''}${f.stationName} ${f.level} 발령`,regionName:f.stationName,
  evidence:`홍수통제소 홍수특보 · ${f.level} · 발표 ${kst(f.issuedAt)} KST · ${f.text}`,observedAt:f.issuedAt,synthetic:false}));
}
