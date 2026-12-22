import React from 'react';
import {Activity,Siren} from 'lucide-react';
import type {NationalLiveState} from '../components/NationalOverview';
import {RISK_POLICY} from '../domain/risk';
// 11-01 관제 P3 수신 감시 띠: 전국 수집 3종 + 지역 수신 4종의 상태·경과를 한 줄로. 실패·오래됨을 "비 없음"으로 보이지 않게 한다.
type Feed={id:string;label:string;state:string;at?:string};
// 11-23 자료마다 정상 갱신 주기가 다르다. 위험 판단(RISK_POLICY)이 오래됐다고 보는 시각과 맞춘다:
// 강수 120분·수위 60분·도로 10분, 대피시설 명단은 하루 1번(+2시간 여유). 한 기준(90분)으로 보면 대피시설은 늘 "확인 필요"가 떴다.
export const FEED_WARN_MINUTES:Record<string,number>={weather:RISK_POLICY.maxWeatherAgeMinutes,river:RISK_POLICY.maxRiverAgeMinutes,traffic:RISK_POLICY.maxTrafficAgeMinutes,shelters:26*60};
const minutes=(iso?:string,now=Date.now())=>{const t=Date.parse(iso??'');return Number.isFinite(t)?Math.max(0,Math.round((now-t)/60000)):null;};
export function feedChips(live:NationalLiveState|undefined,receptions:Feed[],now=Date.now()){
 const chips:Array<{id:string;label:string;tone:'ok'|'warn'|'bad'|'wait';text:string}>=[];
 const nat=(id:string,label:string,f?:{state:string;fetchedAt?:string;observedAt?:string})=>{
  if(!live)return;const age=minutes(f?.observedAt??f?.fetchedAt,now);
  const tone=!f?(live.failed?'bad':'wait'):f.state==='received'||f.state==='partial'?(age!==null&&age>75?'warn':'ok'):f.state==='stale'?'warn':'bad';
  chips.push({id,label,tone,text:!f?(live.failed?'응답 없음':'수신 중'):f.state==='received'||f.state==='partial'?(age===null?'수신':`${age}분 전`):f.state==='stale'?'오래됨':'실패'});
 };
 nat('rain','전국 강수',live?.data?.rain);nat('warning','특보',live?.data?.warnings);nat('alert','재난문자',live?.data?.alerts);
 for(const f of receptions.filter(f=>['weather','river','traffic','shelters'].includes(f.id))){const age=minutes(f.at,now),limit=FEED_WARN_MINUTES[f.id]??90;chips.push({id:f.id,label:f.label,tone:f.state==='received'?(age!==null&&age>limit?'warn':'ok'):f.state==='waiting'||f.state==='loading'?'wait':f.state==='stale'||f.state==='retained'?'warn':'bad',text:f.state==='received'?(age===null?'수신':`${age}분 전`):f.state==='waiting'||f.state==='loading'?'조회 중':f.state==='stale'||f.state==='retained'?(age===null?'지연':`지연 · ${age}분 전`):'미수신'});}
 return chips;
}
export function FeedWatchBar({live,receptions,incidents,onIncidents}:{live?:NationalLiveState;receptions:Feed[];incidents?:{open:number;needsCheck:number}|null;onIncidents?:()=>void}){
 const chips=feedChips(live,receptions);const problems=chips.filter(c=>c.tone==='bad'||c.tone==='warn');
 // 11-23 Codex 지적: 아직 조회 중인 자료가 있는데 '전 자료 정상'이라고 하지 않는다.
 const waiting=chips.filter(c=>c.tone==='wait').length;
 // 11-24 개선안 1: 정상일 때는 "자료 수신 정상 7/7" 한 줄, 기관별 칩은 펼쳐서 본다. 문제·조회 중이면 처음부터 펼친다.
 const okCount=chips.filter(c=>c.tone==='ok').length;
 return <div className={`feed-watch-bar${problems.length?' has-problem':''}`} role="status" aria-label="수신 감시">
  <details className="feed-watch-fold" open={problems.length>0||undefined}>
   <summary className="feed-watch-title"><Activity size={16}/>{problems.length?<b>수신 감시 · {problems.length}개 자료 확인 필요</b>:waiting||!chips.length?<b>수신 감시 · 조회 중 {waiting}개</b>:<b className="ok">자료 수신 정상 {okCount}/{chips.length}</b>}<span className="feed-watch-more">기관별 보기</span></summary>
   <div className="feed-watch-chips">{chips.map(c=><span key={c.id} data-tone={c.tone}><i/>{c.label} <small>{c.text}</small></span>)}</div>
  </details>
  {incidents&&<button className="feed-watch-incidents" data-urgent={incidents.needsCheck>0} onClick={onIncidents}><Siren size={15}/>열린 사건 {incidents.open} · 확인 필요 {incidents.needsCheck}</button>}
 </div>;
}
