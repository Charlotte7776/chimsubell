import React from 'react';
import {ArrowRight,FlaskConical} from 'lucide-react';
// 11-24 개선안 7: 인증 전 사건·제보 화면이 입력칸뿐이라 기능이 안 보였다 → 처리 흐름 그림 + 시연 데이터로 보기.
const FLOWS={
 incident:{title:'사건은 이렇게 처리됩니다',steps:[['접수','강수·특보·하천·재난문자·시민 제보가 기준을 넘으면 자동 접수(직접 접수도 가능)'],['확인','담당자가 근거·CCTV를 보고 확인 · 담당 지정'],['조치','현장·유관 부서에 조치 요청 → 회신 기록'],['완료','처리 메모와 함께 완료 · 일일 보고·인수인계에 자동 정리']],demo:'/dashboard?scenario=%EC%B9%A8%EC%88%98%EC%9C%84%ED%97%98&view=incidents'},
 report:{title:'시민 제보는 이렇게 처리됩니다',steps:[['접수','시민 앱에서 사진·위치·내용으로 제보(원문은 비공개)'],['확인','운영자가 근거·시각·범위를 검토 · 자동 승인 없음'],['조치','승인하면 공개 요약을 시민 지도·경로에 반영, 필요하면 사건으로 등록'],['완료','유효시간이 지나면 지도에서 자동으로 내려감']],demo:'/dashboard?scenario=%EC%B9%A8%EC%88%98%EC%9C%84%ED%97%98&view=reviews'},
} as const;
export function OpsFlowIntro({kind}:{kind:keyof typeof FLOWS}){
 const f=FLOWS[kind];
 return <section className="ops-flow" aria-label={f.title}><header><h3>{f.title}</h3><a className="ops-flow-demo" href={f.demo}><FlaskConical size={15}/>시연 데이터로 보기</a></header>
  <ol>{f.steps.map(([t,d],i)=><li key={t}><b><span>{i+1}</span>{t}</b><p>{d}</p>{i<f.steps.length-1&&<ArrowRight className="ops-flow-arrow" size={18} aria-hidden="true"/>}</li>)}</ol>
  <small>실제 사건·제보 목록은 운영자 인증 후에만 열립니다. 시연 데이터는 가상이며 저장되지 않습니다.</small></section>;
}
