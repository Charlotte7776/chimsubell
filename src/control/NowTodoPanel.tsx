import React,{useEffect,useRef,useState} from 'react';
import {BellRing,ChevronRight,ClipboardCheck,CloudRain,Database,MessageSquareWarning,Scale,Siren} from 'lucide-react';
import {alarmPermissionLabel,alarmPermissionNow,enableDangerAlarm,showSystemNotification,vibrate,type AlarmPermission} from '../components/dangerAlarmRuntime';

// 11-01 지역 상황판 '지금 할 일': 메뉴 버튼 대신 지금 확인할 건수를 보여준다. 0건도 그대로 표시한다.
export type TodoItem={id:string;label:string;value:string;detail:string;tone:'urgent'|'warn'|'ok'|'info';onClick?:()=>void};
export function NowTodoPanel({items,synthetic,alertSlot}:{items:TodoItem[];synthetic:boolean;alertSlot?:React.ReactNode}){
 const icon=(id:string)=>id==='ai-opinion'?<Scale size={20}/>:id==='incidents'?<Siren size={20}/>:id==='reports'?<MessageSquareWarning size={20}/>:id==='rain'?<CloudRain size={20}/>:id==='feeds'?<Database size={20}/>:<ClipboardCheck size={20}/>;
 return <section className="desk-card control-action-panel now-todo" aria-label="지금 할 일"><header><h2>지금 할 일</h2>{synthetic&&<span className="control-tag synthetic">시연값</span>}</header>
  <ul>{items.map(i=><li key={i.id}><button data-tone={i.tone} onClick={i.onClick} disabled={!i.onClick}>{icon(i.id)}<span><strong>{i.label}</strong><small>{i.detail}</small></span><b>{i.value}</b>{i.onClick&&<ChevronRight size={16}/>}</button></li>)}</ul>
  {!synthetic&&<OperatorAlertToggle/>}
  {alertSlot}
 </section>;
}
function OperatorAlertToggle(){
 const [perm,setPerm]=useState<AlarmPermission>(alarmPermissionNow);
 if(perm==='granted')return <p className="now-todo-alert on"><BellRing size={15}/>제보·사건 알림 켜짐 · 새 제보나 확인 필요 사건이 생기면 이 PC에 알림</p>;
 return <p className="now-todo-alert"><BellRing size={15}/>{perm==='unsupported'||perm==='denied'?alarmPermissionLabel(perm):'새 시민 제보·사건 알림이 꺼져 있습니다.'}{perm==='default'&&<button onClick={()=>void enableDangerAlarm().then(r=>setPerm(r.permission))}>알림 켜기</button>}</p>;
}
// 관제 화면이 열려 있는 동안 1분마다 공개 요약(건수)을 받아, 새 시민 제보·확인 필요 사건이 늘면 알린다(탭이 뒤에 있어도 동작).
export type OpsSummary={open:number;needsCheck:number;high:number;overdue:number;pendingReports:number};
export function useOperatorAlerts(enabled:boolean){
 const [summary,setSummary]=useState<OpsSummary|null>(null),[toast,setToast]=useState<string|null>(null);
 const previous=useRef<OpsSummary|null>(null);
 useEffect(()=>{
  if(!enabled)return;let active=true;
  const load=async()=>{try{const r=await fetch('/api/incidents/summary',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)return;const v=await r.json();
   const next:OpsSummary={open:Number(v.open)||0,needsCheck:Number(v.needsCheck)||0,high:Number(v.high)||0,overdue:Number(v.overdue)||0,pendingReports:Number(v.pendingReports)||0};
   if(!active)return;const before=previous.current;previous.current=next;setSummary(next);
   if(!before)return;
   const newReports=next.pendingReports-before.pendingReports,newIncidents=next.needsCheck-before.needsCheck;
   if(newReports>0||newIncidents>0){
    const text=[newReports>0?`새 시민 제보 ${newReports}건`:'',newIncidents>0?`확인 필요 사건 ${newIncidents}건`:''].filter(Boolean).join(' · ');
    setToast(text);vibrate([300,120,300]);
    void showSystemNotification({title:'[침수벨 관제] '+text,body:'관제 화면에서 확인하세요. 제보만으로 통행 안전을 판단하지 않습니다.',vibrate:[300,120,300],tag:'chimsubell-operator',synthetic:false});
   }}catch{/* 다음 주기에 다시 */}};
  void load();const t=window.setInterval(()=>void load(),60_000);return()=>{active=false;clearInterval(t);};
 },[enabled]);
 return {summary,toast,clearToast:()=>setToast(null)};
}
export function OperatorToast({text,onOpen,onClose}:{text:string;onOpen:()=>void;onClose:()=>void}){
 return <div className="operator-toast" role="alert"><BellRing size={20}/><strong>{text}</strong><button onClick={onOpen}>확인하러 가기</button><button className="quiet" aria-label="닫기" onClick={onClose}>✕</button></div>;
}
