import React from 'react';
export function RouteSteps({step}:{step:2|3}){
 return <ol className="route-steps" aria-label="가는 길 확인 순서">{['시설 선택','경로 검사','지도 안내'].map((label,i)=><li key={label} aria-current={i+1===step?'step':undefined} className={i+1===step?'current':i+1<step?'done':''}><span>{i+1}</span>{label}</li>)}</ol>;
}
