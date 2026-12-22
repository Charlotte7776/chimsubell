// 11-01 위험(빨강) 전환 시 진동·알림. 재난문자처럼 보이되 공식 재난문자가 아니라고 반드시 적는다.
// 판단은 기존 assessRisk 결과(level)만 쓰고, 여기서 위험을 새로 판정하지 않는다.
import type {AIRiskAnalysis} from '../types';
export type RiskLevel=NonNullable<AIRiskAnalysis['level']>;
export const DANGER_VIBRATION=[600,200,600,200,900];
export const DANGER_ALARM_TAG='chimsubell-danger';
export const DANGER_ALARM_PREF_KEY='rainpath.dangerAlarm';
export interface DangerAlarmMessage{title:string;body:string;vibrate:number[];tag:string;synthetic:boolean}
// 위험이 아니던 상태에서 위험이 되었을 때만 1회. 같은 조회 위치·같은 모드 안에서 반복하지 않는다.
export function dangerTransition(previous:RiskLevel|undefined|null,next:RiskLevel|undefined|null){
 return next==='위험'&&previous!=='위험';
}
// 12-07 Codex 점검: 담당자가 올린 단계로 울린 알림도 '관측 기반'이라고 적혔다 → operator면 '담당자 확인 단계'.
export function dangerAlarmMessage({address,synthetic,now=Date.now(),operator=false}:{address:string;synthetic:boolean;now?:number;operator?:boolean}):DangerAlarmMessage{
 const time=new Date(now+9*3600_000);const hhmm=`${String(time.getUTCHours()).padStart(2,'0')}:${String(time.getUTCMinutes()).padStart(2,'0')}`;
 const place=address.trim()||'조회 지역';
 return {
  title:synthetic?'[합성 시연] 침수 위험!':'[침수벨] 침수 위험!',
  body:`${hhmm} ${place} ${operator?'담당자 확인 단계':'관측 기반 위험 단계'} ‘위험’. 지하차도·하천변·잠긴 길에 들어가지 말고 대피시설을 확인하세요.${synthetic?' 시연값이며 실제 경보가 아닙니다.':' 앱 보조 판단이며 공식 재난문자가 아닙니다.'}`,
  vibrate:DANGER_VIBRATION,tag:DANGER_ALARM_TAG,synthetic,
 };
}
export type DangerAlarmPreference='on'|'off';
export function readDangerAlarmPreference(storage:Pick<Storage,'getItem'>|undefined):DangerAlarmPreference{
 try{return storage?.getItem(DANGER_ALARM_PREF_KEY)==='off'?'off':'on';}catch{return 'on';}
}
