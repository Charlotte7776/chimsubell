import React,{useEffect,useRef,useState} from 'react';
import {BellRing,Siren,X} from 'lucide-react';
import {useAppContext} from '../AppContext';
import {DANGER_ALARM_PREF_KEY,dangerAlarmMessage,dangerTransition,readDangerAlarmPreference,type DangerAlarmMessage,type RiskLevel} from '../domain/dangerAlarm';
import {alarmPermissionLabel,alarmPermissionNow,enableDangerAlarm,refreshAlarmPermission,showSystemNotification,testAlarmMessage,vibrate,type AlarmPermission} from './dangerAlarmRuntime';
import {hasNativeAlarm,nativeWatch} from './nativeAlarmBridge';
import {safeLocalStorage} from '../polyfills';
import {combinedLight,useAlertCheck} from './AlertCheckCard';
import {displayLevel,overrideFor,overrideRaises} from '../domain/levelOverride';
// 11-30 앱을 닫아도 위험 알림(앱 0.3.12+). 앱이 'watch'를 알아들으면 안내 문구를 바꾼다(옛 앱·브라우저는 '앱이 열려 있을 때만').
let watchSupported=false;const watchListeners=new Set<()=>void>();
const setWatchSupported=(v:boolean)=>{if(watchSupported===v)return;watchSupported=v;watchListeners.forEach(fn=>fn());};
function useWatchSupported(){const [,bump]=useState(0);useEffect(()=>{const fn=()=>bump(n=>n+1);watchListeners.add(fn);return()=>{watchListeners.delete(fn);};},[]);return watchSupported;}
export const closedAppNote=(supported:boolean)=>supported?'앱을 닫아도 15분마다 확인해 알려요.':'앱이 열려 있을 때만 울려요.';
// 11-12 앱(0.3.0+) 안에서는 권한을 비동기로 확인한 뒤에 켜기 띠를 보여 준다(이미 허용한 사람에게 띠가 깜빡이지 않게).
function useAlarmPermission(){
 const [permission,setPermission]=useState<AlarmPermission>(alarmPermissionNow);
 const [ready,setReady]=useState(()=>!hasNativeAlarm());
 useEffect(()=>{if(!hasNativeAlarm())return;let live=true;void refreshAlarmPermission().then(p=>{if(live){setPermission(p);setReady(true);}});return()=>{live=false;};},[]);
 return [permission,setPermission,ready] as const;
}

export function DangerAlarm(){
 const {mockData,demoState,trainingStep,currentScreen,community}=useAppContext();
 const synthetic=demoState!=='평상시'||trainingStep!==null;
 // 11-19 2단계 판단에서 '위험'(내 지역 문자 + 2km 안 통제·대피 또는 이 위치 강한 비)이면 같은 위험 알림을 울린다.
 const check=useAlertCheck();
 // 11-24: 홈·관제·운전 모드와 같은 최종 단계(combinedLight)를 쓴다.
 // 12-07 Codex 점검: 담당자가 '위험'으로 올리면 홈은 위험인데 알림은 울리지 않았다 → 홈과 같은 displayLevel.
 const ruleLevel=combinedLight(mockData.aiAnalysis,check),operator=synthetic?null:overrideFor(community,mockData.userLocation);
 const level=((synthetic?mockData.aiAnalysis.level:displayLevel(ruleLevel,operator))??'판단 보류') as RiskLevel;
 const byOperator=!synthetic&&overrideRaises(ruleLevel,operator);
 const scope=`${synthetic?'demo':'live'}:${mockData.userLocation.lat},${mockData.userLocation.lng}`;
 const previous=useRef<{scope:string;level:RiskLevel|null}>({scope,level:null});
 const [permission,setPermission,permissionReady]=useAlarmPermission();
 const [preference,setPreference]=useState(()=>readDangerAlarmPreference(safeLocalStorage()));
 const [optinHidden,setOptinHidden]=useState(()=>{try{return sessionStorage.getItem(DANGER_ALARM_PREF_KEY+'.optin')==='hidden';}catch{return false;}});
 const [fired,setFired]=useState<{message:DangerAlarmMessage;delivered:boolean}|null>(null);
 const [tested,setTested]=useState<string|null>(null);
 useEffect(()=>{
  if(currentScreen==='onboarding')return;
  const last=previous.current;const changedScope=last.scope!==scope;
  const from=changedScope?null:last.level;previous.current={scope,level};
  if(!dangerTransition(from,level))return;
  const message=dangerAlarmMessage({address:mockData.userLocation.address,synthetic,operator:byOperator});
  vibrate(message.vibrate);
  let active=true;
  (preference==='on'?showSystemNotification(message):Promise.resolve(false)).then(delivered=>{if(active)setFired({message,delivered});});
  return()=>{active=false;};
 },[level,scope,currentScreen,preference,synthetic,mockData.userLocation.address]);
 useEffect(()=>{if(level!=='위험')setFired(null);},[level]);
 // 11-30 살피는 지역을 앱에 맡긴다(실데이터일 때만. 시연·훈련 중에는 기존 설정을 건드리지 않는다).
 const watchSupportedNow=useWatchSupported();
 const {lat:wLat,lng:wLng,address:wLabel}=mockData.userLocation;
 useEffect(()=>{
  if(synthetic||!permissionReady||!hasNativeAlarm()||!Number.isFinite(wLat)||!Number.isFinite(wLng))return;
  let live=true;
  void nativeWatch({lat:wLat,lng:wLng,label:wLabel||'살피는 지역',on:preference==='on'&&permission==='granted'}).then(r=>{if(live)setWatchSupported(r==='scheduled'||r==='stopped');});
  return()=>{live=false;};
 },[synthetic,permissionReady,wLat,wLng,wLabel,preference,permission]);
 const enable=async()=>{
  setPreference('on');const result=await enableDangerAlarm();setPermission(result.permission);
  setTested(result.permission==='granted'?(result.tested?'시험 알림을 보냈어요. 알림창을 확인하세요.':'허용됐지만 알림창 표시에 실패했어요.'):alarmPermissionLabel(result.permission));
 };
 const hideOptin=()=>{setOptinHidden(true);try{sessionStorage.setItem(DANGER_ALARM_PREF_KEY+'.optin','hidden');}catch{/* 저장 불가 */}};
 if(currentScreen==='onboarding')return null;
 if(fired)return <div className="danger-alarm-bar fired" role="alert"><Siren size={22}/><div>{fired.message.synthetic?(demoState.startsWith('과거 사건')?'과거 기록 재현 · 위험 알림 예시':'합성 시연 · 위험 알림을 울렸어요'):'위험 단계 전환 · 진동 알림을 울렸어요'}<small>{fired.delivered?'휴대폰 알림창에도 보냈어요. ':permission==='granted'?'알림창 발송은 실패했어요. ':'알림창은 꺼져 있어요(더보기에서 켜기). '}공식 재난문자가 아니에요.</small></div><button className="quiet" aria-label="알림 띠 닫기" onClick={()=>setFired(null)}><X size={18}/></button></div>;
 if(tested)return <div className="danger-alarm-bar optin" role="status"><BellRing size={20}/><div>{tested}<small>위험(빨강) 단계가 되면 자동으로 울려요. 더보기에서 다시 시험할 수 있어요.</small></div><button className="quiet" aria-label="닫기" onClick={()=>setTested(null)}><X size={18}/></button></div>;
 // 11-30 Codex·Claude 점검: 설정 권유 띠가 위험지도·경로·대피시설·제보 화면의 버튼과 문구를 덮었다 → 권유는 홈에서만(위험 알림 띠는 그대로 모든 화면).
 if(permissionReady&&permission==='default'&&!optinHidden&&currentScreen==='home')return <div className="danger-alarm-bar optin" role="region" aria-label="위험 알림 설정"><BellRing size={20}/><div>빨강(위험)이 되면 진동으로 알릴까요?<small>{closedAppNote(watchSupportedNow)}</small></div><button onClick={()=>void enable()}>알림 켜기</button><button className="quiet" onClick={hideOptin}>나중에</button></div>;
 return null;
}
// 더보기 화면용 설정 카드: 현재 권한 상태, 켜기, 시험 울리기.
export function DangerAlarmSettings(){
 const [permission,setPermission]=useAlarmPermission();
 const [note,setNote]=useState<string>('');
 const supported=useWatchSupported();
 const enable=async()=>{const r=await enableDangerAlarm();setPermission(r.permission);setNote(r.permission==='granted'?(r.tested?'시험 알림을 보냈어요.':'허용됐지만 알림창 표시에 실패했어요.'):alarmPermissionLabel(r.permission));};
 const test=async()=>{const v=vibrate(testAlarmMessage().vibrate);const shown=await showSystemNotification(testAlarmMessage());setNote(`${v?'진동 울림':'이 기기는 진동 미지원(PC·아이폰)'} · ${shown?'알림창 보냄':permission==='granted'?'알림창 실패':'알림창은 권한이 없어 생략'}`);};
 return <section className="danger-alarm-settings" aria-labelledby="danger-alarm-title"><div className="danger-alarm-settings-head"><BellRing size={28}/><span><strong id="danger-alarm-title">침수 위험 알림 · 진동</strong><small>위험(빨강) 단계가 되면 진동으로 알리고 휴대폰 알림창에도 띄워요. 알림 소리는 휴대폰 알림 설정을 따라요. {closedAppNote(supported)}{supported?' 휴대폰 절전 상태에서는 몇 분 늦을 수 있어요.':''}</small></span></div>
  <p role="status">알림 권한: {alarmPermissionLabel(permission)}{note?` · ${note}`:''}</p>
  <div className="danger-alarm-settings-actions">{permission!=='granted'&&permission!=='unsupported'&&<button onClick={()=>void enable()}>알림 켜기</button>}<button className="quiet" onClick={()=>void test()}>시험 울리기</button></div>
  <small>공식 재난문자가 아닌 앱 보조 알림입니다. 시험 알림도 실제 경보가 아닙니다.</small></section>;
}
