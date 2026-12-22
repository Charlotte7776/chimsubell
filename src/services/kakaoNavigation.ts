import type {NavigationDestination} from '../domain/navigationHandoff';
import {kakaoNaviDestination} from '../domain/navigationHandoff';
type NaviSdk={init:(key:string)=>void;isInitialized:()=>boolean;Navi?:{start:(options:ReturnType<typeof kakaoNaviDestination>)=>void}};
declare global{interface Window{Kakao?:NaviSdk}}
// Version and integrity from the official download page, checked 2026-10-31.
export const KAKAO_NAVI_SDK={url:'https://t1.kakaocdn.net/kakao_js_sdk/2.8.4/kakao.min.js',integrity:'sha384-BGX7Wb16GmRFagri4bLJV2DgipVZaU2AI812GZtHtHzzDQJnfHasDXN5houxv45w'};
let pending:Promise<NaviSdk>|null=null;
export function loadKakaoNavigation():Promise<NaviSdk>{
 if(pending)return pending;
 pending=new Promise<NaviSdk>((resolve,reject)=>{
  const controller=new AbortController();let script:HTMLScriptElement|undefined,finished=false;
  const done=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);controller.abort();if(error){script?.remove();reject(error);}else resolve(window.Kakao!);};
  const timer=setTimeout(()=>done(new Error('내비 연결 준비가 늦어지고 있어요. 카카오맵으로 확인하거나 다시 시도해 주세요.')),12000);
  void fetch('/api/config',{signal:controller.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(config=>{
   if(finished)return;const key=config?.kakaoMapKey;
   if(typeof key!=='string'||!key.trim()||key.length>256)throw Error();
   const ready=()=>{try{const sdk=window.Kakao;if(!sdk?.init||!sdk.isInitialized)throw Error();if(!sdk.isInitialized())sdk.init(key);if(!sdk.Navi?.start)throw Error();done();}catch{done(new Error('카카오내비 설정을 확인할 수 없어요. 카카오맵으로 확인해 주세요.'));}};
   if(window.Kakao){ready();return;}
   script=document.createElement('script');script.src=KAKAO_NAVI_SDK.url;script.integrity=KAKAO_NAVI_SDK.integrity;script.crossOrigin='anonymous';script.onload=ready;script.onerror=()=>done(new Error('카카오내비를 불러오지 못했어요. 카카오맵으로 확인해 주세요.'));document.head.appendChild(script);
  }).catch(()=>done(new Error('카카오내비 연결 설정을 불러오지 못했어요.')));
 }).catch(e=>{pending=null;throw e;});return pending;
}
export function requestKakaoNavigation(destination:NavigationDestination){
 if(!window.Kakao?.isInitialized()||!window.Kakao.Navi?.start)throw new Error('카카오내비 연결 준비를 기다려 주세요.');
 window.Kakao.Navi.start(kakaoNaviDestination(destination));
}
