import React,{useState} from 'react';
import {Building2,KeyRound,Lock,RefreshCw} from 'lucide-react';
import {facilityLiveStatus,type FacilityCheck} from '../domain/operations';
import {ShelterCctv} from './ShelterCctv';
import {ShelterContextCard} from './ShelterContextCard';
// 11-12 관제 담당자가 대피시설 상태(개방·혼잡·마감·폐쇄)를 누르면 시민 앱 시설 카드에 1분 안에 표시된다.
// 재난문자에 '○○ 대피소 개방'이 오면 서버가 자동으로 '개방(재난문자 안내)'을 먼저 채운다. 더 늦은 입력이 이긴다.
// 11-27 심사·견학용: 관리자 키가 없어도 모든 버튼을 눌러 볼 수 있다(체험). 체험은 이 화면에서만 바뀌고 서버·시민 앱에 저장하지 않는다.
// 실제 저장은 관리자 키를 넣어 서버가 확인한 뒤에만 한다(저장 API는 원래 서버에서 키를 검사).
type Shelter={id:string;name:string;address?:string;distance?:number;lat?:number;lng?:number;operationalEvidence?:FacilityCheck};
const TOKEN_KEY='rainpath.operatorToken.session';
export const SHELTER_ACTIONS=[
 {id:'open',label:'개방',body:{operation:'open',remainingPlaces:null}},
 {id:'busy',label:'혼잡',body:{operation:'open',remainingPlaces:null,crowding:'busy'}},
 {id:'full',label:'마감',body:{operation:'open',remainingPlaces:0}},
 {id:'closed',label:'폐쇄',body:{operation:'closed',remainingPlaces:null}},
 // 11-19 침수됨: 시민 앱 추천에서 빠지고 "침수됨 · 다른 시설 이용"으로 표시.
 {id:'flooded',label:'침수됨',body:{operation:'unknown',remainingPlaces:null,access:'blocked',flooded:true}},
] as const;
export const SHELTER_STATUS_HOURS=6;
export function shelterStatusBody(shelterId:string,action:typeof SHELTER_ACTIONS[number],previous?:FacilityCheck,now=Date.now()){
 // 서버 시계보다 조금 앞서도 거부되지 않게 30초 당기되, 이전 기록보다는 늦어야 한다.
 const at=Math.max(now-30_000,previous?Date.parse(previous.checkedAt)+1000:0);
 return {shelterId,access:'unknown',...action.body,checkedAt:new Date(at).toISOString(),expiresAt:new Date(at+SHELTER_STATUS_HOURS*3600_000).toISOString(),source:'관제 담당자 입력'};
}
/** 서버에 실제로 저장하는가: 실데이터이고 서버가 확인한 관리자 키가 있을 때만. 나머지는 화면 안 체험. */
export function savesToServer(synthetic:boolean,token:string){return !synthetic&&token.length>=32;}
const readToken=()=>{try{return sessionStorage.getItem(TOKEN_KEY)??'';}catch{return '';}};
export function ShelterStatusPanel({shelters,synthetic}:{shelters:Shelter[];synthetic:boolean}){
 const [token,setToken]=useState(readToken),[draft,setDraft]=useState(''),[checking,setChecking]=useState(false),[keyOpen,setKeyOpen]=useState(false);
 const [saved,setSaved]=useState<Record<string,FacilityCheck>>({}),[busy,setBusy]=useState(''),[message,setMessage]=useState('');
 const list=shelters.slice().sort((a,b)=>(a.distance??99)-(b.distance??99)).slice(0,8);
 const real=savesToServer(synthetic,token),trial=!synthetic&&!real;
 const lock=()=>{try{sessionStorage.removeItem(TOKEN_KEY);}catch{}setToken('');setMessage('관리자 입력을 잠갔습니다 · 이제 누르면 체험(저장 안 함)입니다.');};
 const unlock=async()=>{
  if(draft.length<32){setMessage('관리자 키를 확인하세요.');return;}
  setChecking(true);setMessage('');
  try{
   // 읽기 전용 관리자 조회로 키를 먼저 확인한다(틀린 키로 실제 저장 모드가 되는 일 방지).
   const r=await fetch('/api/operator',{headers:{Authorization:'Bearer '+draft},cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(15000)});
   if(r.status===401||r.status===403){setMessage('관리자 키가 맞지 않습니다.');return;}
   if(!r.ok){setMessage(`확인 실패(${r.status}) · 잠시 뒤 다시`);return;}
   try{sessionStorage.setItem(TOKEN_KEY,draft);}catch{}
   setToken(draft);setDraft('');setKeyOpen(false);setMessage('관리자 키 확인 · 이제 누르면 서버에 저장되고 시민 앱에 표시됩니다.');
  }catch{setMessage('확인 실패 · 연결을 확인하세요.');}finally{setChecking(false);}
 };
 const save=async(s:Shelter,action:typeof SHELTER_ACTIONS[number])=>{
  const previous=saved[s.id]??s.operationalEvidence;setBusy(s.id+action.id);setMessage('');
  try{
   if(!real){const body=shelterStatusBody(s.id,action,previous) as FacilityCheck;setSaved(v=>({...v,[s.id]:body}));setMessage(`${s.name} · ${action.label} (${synthetic?'합성 시연':'체험'} · 저장 안 함${trial?' · 실제 저장은 관리자 키':''})`);return;}
   const r=await fetch('/api/operator/facilities',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-RainPath-Action':'1'},credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify(shelterStatusBody(s.id,action,previous))});
   const v=await r.json().catch(()=>({}));
   if(r.status===401||r.status===403){lock();throw Error('관리자 키가 만료됐거나 맞지 않습니다. 다시 입력하세요.');}
   if(!r.ok)throw Error(v?.message||`저장 실패(${r.status})`);
   setSaved(x=>({...x,[s.id]:v.item}));setMessage(`${s.name} · ${action.label} 저장 · 시민 앱에 1분 안에 표시`);
  }catch(e){setMessage(e instanceof Error?e.message:'저장 실패');}finally{setBusy('');}
 };
 return <section className="desk-card shelter-status-panel">
  <header><h2><Building2 size={19}/>대피시설 개방·혼잡 입력{trial&&<span className="control-tag synthetic">체험 · 저장 안 함</span>}</h2>
   <small>{real?`누르면 시민 앱 시설 카드에 표시 · ${SHELTER_STATUS_HOURS}시간 뒤 자동 만료 · 재난문자 '대피소 개방'은 자동 반영`:trial?'누구나 눌러 볼 수 있어요 · 결과는 이 화면에서만 바뀌고 시민 앱에는 반영되지 않아요':`합성 시연 · 저장 안 함`}</small>
   {!synthetic&&(real?<button type="button" className="shelter-status-lock" onClick={lock}><Lock size={14}/>관리자 입력 잠그기</button>
    :!keyOpen&&<button type="button" className="shelter-status-lock" onClick={()=>setKeyOpen(true)}><KeyRound size={14}/>관리자 키로 실제 저장</button>)}
  </header>
  {trial&&keyOpen&&<form className="shelter-status-token" onSubmit={e=>{e.preventDefault();void unlock();}}>
   <KeyRound size={16}/><input type="password" autoComplete="off" aria-label="관리자 키" placeholder="관리자 키(사건 보드와 같음)" value={draft} onChange={e=>setDraft(e.target.value)}/>
   <button type="submit" disabled={checking}>{checking?<RefreshCw size={14} className="animate-spin"/>:null}확인</button><button type="button" className="quiet" onClick={()=>{setKeyOpen(false);setDraft('');}}>취소</button></form>}
  <ul>{list.map(s=>{const status=facilityLiveStatus(saved[s.id]??s.operationalEvidence);return <li key={s.id}>
   <div><strong>{s.name}</strong><small>{Number.isFinite(s.distance)?`${Number(s.distance).toFixed(1)}km · `:''}{status?`${status.label} · ${status.via} ${status.at}`:'상태 기록 없음'}</small></div>
   <div className="shelter-status-actions" role="group" aria-label={s.name+' 상태 입력'}>{SHELTER_ACTIONS.map(a=><button key={a.id} data-tone={a.id} aria-pressed={status?.tone===a.id} disabled={!!busy} onClick={()=>void save(s,a)}>{busy===s.id+a.id?<RefreshCw size={14} className="animate-spin"/>:null}{a.label}</button>)}</div>
   {Number.isFinite(s.lat)&&Number.isFinite(s.lng)&&<div className="shelter-cctv-slot">{!synthetic&&<ShelterContextCard lat={s.lat!} lng={s.lng!}/>}<ShelterCctv lat={s.lat!} lng={s.lng!} synthetic={synthetic} operator={real}/></div>}
  </li>;})}{!list.length&&<li className="shelter-status-empty">조회 지역의 등록 시설을 불러오는 중이거나 없습니다.</li>}</ul>
  {message&&<p className="shelter-status-message" role="status">{message}</p>}
 </section>;
}
