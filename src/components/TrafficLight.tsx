import React from 'react';
import {Clock3,CloudRain} from 'lucide-react';
import type {AIRiskAnalysis} from '../types';
// 11-01 가족 피드백: '낮음' 글자 대신 신호등. 낮음=초록 천천히 깜빡, 주의·경계=노랑, 위험=빨강 빠르게 깜빡, 판단 보류=모두 꺼짐.
// 색만으로 뜻을 전하지 않도록 바로 옆에 단계 글자를 함께 둔다(호출하는 쪽에서 표시).
// 12-07 관제 AI 의견·단계 올리기 버튼에도 같은 신호등(sm: 버튼 안 작은 크기).
export function TrafficLight({level,size='md'}:{level:AIRiskAnalysis['level'];size?:'sm'|'md'|'lg'}){
 const active=level==='위험'?'red':level==='경계'||level==='주의'?'yellow':level==='낮음'?'green':null;
 return <span className={`traffic-light size-${size}`} role="img" aria-label={`위험 신호 ${level??'판단 보류'}`} data-active={active??'none'}>
  {(['red','yellow','green'] as const).map(c=><i key={c} className={`lamp lamp-${c}${active===c?' on':''}`} aria-hidden="true"/>)}
 </span>;
}
// 1시간 예보 픽토그램: 구름(비) + 시계. '현재 비'와 구분한다.
export function ForecastIcon({size=19}:{size?:number}){
 return <span className="forecast-icon" aria-hidden="true" style={{width:size+4,height:size}}><CloudRain size={size}/><Clock3 size={Math.round(size*0.58)} className="forecast-icon-clock"/></span>;
}
