import React from 'react';
import {CloudRain,TriangleAlert,Info} from 'lucide-react';
import {RAIN_TERMS_URL,type RainIntensity} from '../domain/rainIntensity';
export function RainIntensityBadge({intensity,forecast=false,synthetic=false}:{intensity:RainIntensity;forecast?:boolean;synthetic?:boolean}){
 const Icon=['strong','very-strong'].includes(intensity.band)?TriangleAlert:CloudRain;
 return <span className="rain-intensity-badge"><Icon size={17} aria-hidden="true"/>{intensity.label}{forecast&&intensity.band!=='unknown'?' 예상':''}{synthetic?' · 시연':''}</span>;
}
export function RainScaleGuide({compact=false}:{compact?:boolean}){
 return <details className="fold-card rain-scale-guide"><summary><Info size={20}/>{compact?'비 색깔은 무슨 뜻인가요?':'강수 색상 기준 · 기상청 강수 강도 참고'}</summary><div className="fold-body"><ul className="rain-scale"><li className="tone-light">3mm/h 미만 · 약한 비</li><li className="tone-moderate">3~15mm/h 미만 · 보통 비</li><li className="tone-strong">15~30mm/h 미만 · 강한 비</li><li className="tone-very-strong">30mm/h 이상 · 매우 강한 비</li></ul><p>색상은 침수벨의 화면 표현이며 국가 지정 색상이 아닙니다. 강수 없음·약한 비도 침수나 통행 안전을 뜻하지 않습니다.</p><p>호우특보는 3시간·12시간 누적 예상 강우량 등의 기준으로 기상청이 발표합니다. 1시간 값으로 특보 발령을 판단하지 않습니다. 수위는 관측소별 기준과 적용 범위 확인이 필요합니다.</p><a href={RAIN_TERMS_URL} target="_blank" rel="noreferrer">기상청 예보용어 원문 ↗</a></div></details>;
}
