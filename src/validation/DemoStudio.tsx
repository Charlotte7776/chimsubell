import React,{useCallback,useEffect,useRef,useState} from 'react';
import { TRAINING_STEPS } from '../domain/trainingFlow';
import { TRAINING_STEP_KEY, TRAINING_READY, trainingMessage } from '../domain/trainingSync';
import './validation.css';
export function DemoStudio(){
  const [step,setStep]=useState(0),[playing,setPlaying]=useState(false);
  const citizenRef=useRef<HTMLIFrameElement>(null),controlRef=useRef<HTMLIFrameElement>(null);
  // 11-26 Codex P2: 저장소 이벤트만 쓰면 저장이 막힌 브라우저에서 단계 버튼만 바뀌고 안쪽 화면은 첫 단계에 남았다.
  // 같은 출처 iframe에 postMessage로 직접 보내고(안쪽 화면이 준비됐다고 알려 오면 다시 보냄), 저장소는 새 창용 보조로 둔다.
  const publish=useCallback(()=>{
    const message=trainingMessage(step);
    try{localStorage.setItem(TRAINING_STEP_KEY,JSON.stringify(message));}catch{/* 저장 막힘: postMessage로 계속 */}
    for(const frame of [citizenRef.current,controlRef.current]){try{frame?.contentWindow?.postMessage(message,window.location.origin);}catch{/* 아직 로드 전 */}}
  },[step]);
  useEffect(publish,[publish]);
  useEffect(()=>{
    const onReady=(e:MessageEvent)=>{if(e.origin===window.location.origin&&e.data&&e.data.type===TRAINING_READY)publish();};
    window.addEventListener('message',onReady);return()=>window.removeEventListener('message',onReady);
  },[publish]);
  useEffect(()=>{if(!playing)return;const timer=setInterval(()=>setStep(s=>{if(s>=4){setPlaying(false);return s;}return s+1;}),12000);return()=>clearInterval(timer);},[playing]);
  return <main className="validation-page demo-studio"><header><div><p className="lab-eyebrow">RAINPATH / PRESENTATION</p><h1>하나의 상황, 두 개의 화면.</h1><p>거제 고현의 가상 사건을 시민 앱과 관제웹에서 함께 재생합니다.</p></div><nav><a href="/validation">검증실</a><a href="/dashboard">실시간 관제</a></nav></header>
    <div className="lab-notice">합성 훈련 전용 · 강수·침수·도로·시설은 시연용이며 실제 경보나 이동 안내를 보내지 않습니다.</div>
    <section className="training-controls"><div className="training-steps">{TRAINING_STEPS.map((s,i)=><button key={s.title} onClick={()=>{setPlaying(false);setStep(i);}} className={step===i?'active':''}><span>0{i+1}</span>{s.title}</button>)}</div><div className="training-caption"><strong>{TRAINING_STEPS[step].detail}</strong><button onClick={()=>{if(step===4)setStep(0);setPlaying(p=>!p);}}>{playing?'일시정지':'연속 재생 (60초)'}</button><button onClick={()=>{setPlaying(false);setStep(0);}}>처음으로</button></div></section>
    <div className="demo-previews"><section><h2>시민 앱 <a href={`/?training=${step}&screen=route`} target="_blank" rel="noreferrer">새 창</a></h2><iframe ref={citizenRef} title="시민 앱 연속 시연" src="/?training=0&screen=route" onLoad={publish}/></section><section><h2>관제웹 <a href={`/dashboard?training=${step}`} target="_blank" rel="noreferrer">새 창</a></h2><iframe ref={controlRef} title="관제웹 연속 시연" src="/dashboard?training=0" onLoad={publish}/></section></div>
  </main>;
}
