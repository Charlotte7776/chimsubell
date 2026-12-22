import React,{useEffect,useRef,useState} from 'react';
import {CloudRain,TriangleAlert,X} from 'lucide-react';
import {useAppContext} from '../AppContext';
import {rainNotice,rainNoticeKey,type RainNotice} from '../domain/rainIntensity';
export function RainAlert(){
 const {mockData,liveData,demoState,trainingStep,currentScreen}=useAppContext();
 const [clock,setClock]=useState(Date.now),[visible,setVisible]=useState(false),[dismissal,setDismissal]=useState(0);
 const seen=useRef(new Set<string>()),dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null);
 const synthetic=demoState!=='평상시'||trainingStep!==null;
 const scope=`${mockData.userLocation.lat},${mockData.userLocation.lng}`;
 const notice=rainNotice(liveData?.weather,{now:clock,offline:typeof navigator!=='undefined'&&!navigator.onLine,synthetic,rain:mockData.weather.currentRainfall,forecast:mockData.weather.expectedRainfall1h});
 const key=notice?rainNoticeKey(scope,notice):'';
 const [active,setActive]=useState<{key:string;notice:RainNotice}|null>(null);
 useEffect(()=>{const tick=()=>setClock(Date.now()),id=window.setInterval(tick,5000);window.addEventListener('online',tick);window.addEventListener('offline',tick);return()=>{clearInterval(id);window.removeEventListener('online',tick);window.removeEventListener('offline',tick);};},[]);
 useEffect(()=>{
  if(!notice||currentScreen==='onboarding'){setVisible(false);setActive(null);return;}
  if(active&&active.key!==key){setVisible(false);setActive(null);return;}
  if(document.visibilityState!=='visible'||seen.current.has(key)||document.querySelector('dialog[open]'))return;
  seen.current.add(key);setActive({key,notice});setVisible(true);
 },[key,clock,currentScreen,dismissal]);
 useEffect(()=>{
  if(!visible||!active)return;
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  dialog.current?.showModal();closeButton.current?.focus();
  return()=>{dialog.current?.close();if(previous?.isConnected)previous.focus();};
 },[visible,active?.key]);
 const dismiss=()=>{setVisible(false);setDismissal(n=>n+1);};
 if(!visible||!active||!notice||active.key!==key)return null;
 const n=notice;
 return <dialog ref={dialog} className="rain-alert-dialog" aria-labelledby="rain-alert-title" aria-describedby="rain-alert-copy" onCancel={e=>{e.preventDefault();dismiss();}}><div className="rain-alert-eyebrow"><CloudRain size={27}/>{n.synthetic?'합성 시연 알림':'침수벨 강수 알림'}<button aria-label="강수 알림 닫기" onClick={dismiss}><X size={24}/></button></div><h2 id="rain-alert-title">{n.label}</h2><strong className="rain-alert-amount">{n.amount}</strong><p>{n.synthetic?'거제시 시연값 · 실제 경보가 아니에요.':mockData.userLocation.address}</p>{n.at&&<p>{n.source==='observed'?'관측':'예보 대상'} {new Date(n.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})} KST</p>}<div id="rain-alert-copy" className="rain-alert-action"><TriangleAlert size={25}/><p>지하차도·하천변·잠긴 길에 들어가지 마세요. 휴대폰 재난문자와 현장 안내를 먼저 확인하세요.</p></div><p className="rain-alert-limit">{n.source==='forecast'?'예보에 따른 앱 알림입니다.':'관측 강수량에 따른 앱 알림입니다.'} 공식 재난문자 발령을 뜻하지 않아요. 앱이 닫혀 있을 때 알림을 보내지 않아요.</p><button ref={closeButton} className="primary-button" onClick={dismiss}>확인했어요 · 화면으로 돌아가기</button></dialog>;
}
