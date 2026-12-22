// 11-01 위험 알림 공통 런타임(홈 상단 띠 + 더보기 설정 카드가 같이 쓴다). 브라우저 API만 다루고 판단은 하지 않는다.
// 11-12 안드로이드 앱(0.3.0+) 안에서는 앱 알림 브리지(nativeAlarmBridge)로 휴대폰 알림창에 보낸다.
import {DANGER_ALARM_PREF_KEY,DANGER_VIBRATION,type DangerAlarmMessage} from '../domain/dangerAlarm';
import {hasNativeAlarm,nativeNotify,nativePermission,requestNativePermission} from './nativeAlarmBridge';

export type AlarmPermission='granted'|'denied'|'default'|'unsupported';
// 앱 안에서는 실제 값을 비동기로 받아야 하므로 처음에는 'default'로 두고 refreshAlarmPermission 으로 갱신한다.
export const alarmPermissionNow=():AlarmPermission=>hasNativeAlarm()?'default':typeof Notification==='undefined'?'unsupported':Notification.permission;
export async function refreshAlarmPermission():Promise<AlarmPermission>{
 if(hasNativeAlarm())return (await nativePermission())??'unsupported';
 return alarmPermissionNow();
}
export const alarmPermissionLabel=(p:AlarmPermission)=>p==='granted'?'허용됨':p==='denied'?(hasNativeAlarm()?'휴대폰에서 꺼짐 · 설정 → 애플리케이션 → 침수벨 → 알림에서 허용':'브라우저에서 차단됨 · 주소창 자물쇠 → 알림에서 허용'):p==='unsupported'?'이 브라우저는 알림 미지원 · 아이폰은 홈 화면에 추가 후 가능':'아직 허용 안 함';
export function vibrate(pattern:number[]|number){try{return Boolean(navigator.vibrate?.(pattern));}catch{return false;}}
export async function showSystemNotification(message:DangerAlarmMessage){
 if(hasNativeAlarm())return nativeNotify(message);
 if(typeof Notification==='undefined'||Notification.permission!=='granted')return false;
 const options:NotificationOptions&{vibrate?:number[];renotify?:boolean}={body:message.body,tag:message.tag,renotify:true,requireInteraction:!message.synthetic,icon:'/brand/chimsubell/chimsubell-icon-192.png',badge:'/brand/chimsubell/chimsubell-icon-192.png',vibrate:message.vibrate,data:{url:'/'}};
 try{
  // 안드로이드 크롬은 페이지 Notification 생성자를 막으므로 서비스워커 알림을 먼저 쓴다.
  const registration=await navigator.serviceWorker?.getRegistration?.();
  if(registration?.showNotification){await registration.showNotification(message.title,options);return true;}
 }catch{/* 아래 페이지 알림으로 대체 */}
 try{new Notification(message.title,options);return true;}catch{return false;}
}
export const testAlarmMessage=():DangerAlarmMessage=>({title:'[침수벨] 알림 시험',body:'침수 위험(빨강) 단계가 되면 이렇게 진동과 함께 알려요. 지금은 시험이며 실제 경보가 아닙니다.',vibrate:DANGER_VIBRATION,tag:'chimsubell-danger-test',synthetic:true});
// 권한 요청은 사용자 버튼 클릭 안에서만 호출한다. 허용되면 바로 시험 알림을 한 번 울린다.
export async function enableDangerAlarm():Promise<{permission:AlarmPermission;tested:boolean;vibrated:boolean}>{
 try{localStorage.setItem(DANGER_ALARM_PREF_KEY,'on');}catch{/* 저장 불가 */}
 const vibrated=vibrate(DANGER_VIBRATION);
 let permission:AlarmPermission;
 if(hasNativeAlarm())permission=(await requestNativePermission())??'unsupported';
 else{
  if(typeof Notification==='undefined')return {permission:'unsupported',tested:false,vibrated};
  try{permission=await Notification.requestPermission();}catch{permission=alarmPermissionNow();}
 }
 const tested=permission==='granted'?await showSystemNotification(testAlarmMessage()):false;
 return {permission,tested,vibrated};
}
