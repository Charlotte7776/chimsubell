// 11-12 안드로이드 앱(0.3.0+) 알림 브리지. 앱의 WebView가 침수벨 서버 문서에만 ChimsubellNative 객체를 주입한다.
// 브라우저(크롬·사파리)에서는 객체가 없으므로 기존 웹 알림 경로를 그대로 쓴다. 판단은 하지 않고 전달만 한다.
type NativePort={postMessage:(data:string)=>void;onmessage:((event:{data:string})=>void)|null};
export type NativePermission='granted'|'denied'|'default';
const port=():NativePort|null=>{try{const p=(globalThis as {ChimsubellNative?:NativePort}).ChimsubellNative;return p&&typeof p.postMessage==='function'?p:null;}catch{return null;}};
export const hasNativeAlarm=()=>port()!==null;
const waiting=new Map<string,(result:string)=>void>();let listening:NativePort|null=null;let seq=0;
function call(type:'permission'|'request'|'notify'|'speak'|'stopSpeak'|'screenReader'|'vibrate'|'watch',extra:Record<string,unknown>={},timeoutMs=8000):Promise<string|null>{
 const p=port();if(!p)return Promise.resolve(null);
 // 페이지가 다시 열리면 주입 객체가 바뀔 수 있으므로, 객체가 바뀌면 수신기를 다시 단다.
 if(listening!==p){listening=p;p.onmessage=event=>{try{const m=JSON.parse(String(event.data)) as {id?:string;result?:string};const done=m.id?waiting.get(m.id):undefined;if(done&&typeof m.result==='string'){waiting.delete(m.id!);done(m.result);}}catch{/* 형식 오류 무시 */}};}
 const id=`m${Date.now().toString(36)}${(seq++).toString(36)}`;
 return new Promise(resolve=>{
  // 권한 창은 사용자가 고를 때까지 기다리므로 요청은 길게 둔다.
  const timer=setTimeout(()=>{waiting.delete(id);resolve(null);},timeoutMs);
  waiting.set(id,result=>{clearTimeout(timer);resolve(result);});
  try{p.postMessage(JSON.stringify({id,type,...extra}));}catch{clearTimeout(timer);waiting.delete(id);resolve(null);}
 });
}
const asPermission=(v:string|null):NativePermission|null=>v==='granted'||v==='denied'||v==='default'?v:null;
export const nativePermission=async()=>asPermission(await call('permission'));
export const requestNativePermission=async()=>asPermission(await call('request',{},120_000));
export const nativeNotify=async(m:{title:string;body:string;tag:string;synthetic:boolean})=>(await call('notify',{title:m.title,body:m.body,tag:m.tag,synthetic:m.synthetic}))==='sent';
// 11-15 장애인 모드 음성 안내(앱 0.3.4+). 앱 화면에는 기기 음성(speechSynthesis)이 없어서 안드로이드 내장 음성으로 읽는다.
// 결과: done(다 읽음) | stopped(멈춤) | failed | unavailable(한국어 음성 없음) | null(옛 앱·브라우저·시간 초과)
export const nativeSpeak=(text:string)=>call('speak',{text:text.slice(0,400)},30_000);
export const nativeStopSpeak=()=>{void call('stopSpeak',{},2000);};
// TalkBack 같은 화면 읽기가 켜져 있으면 true. 옛 앱·브라우저는 알 수 없으므로 false.
export const nativeScreenReaderOn=async()=>(await call('screenReader',{},2000))==='on';
// 11-21 장애인 모드 진동 구분(앱 0.3.5+). 앱이 정해 둔 무늬(low|caution|danger)만 고른다. 결과 done이 아니면(옛 앱 등) 브라우저 진동으로 넘어간다.
export const nativeVibrate=async(level:'low'|'caution'|'danger')=>(await call('vibrate',{level},2000))==='done';
// 11-30 앱을 닫아도 위험 알림(앱 0.3.12+). 살피는 지역(약 100m 단위)을 앱에 맡기면 앱이 15분마다 서버(/api/risk-watch)에 묻는다.
// 결과: scheduled(지켜보는 중) | stopped(끔) | unknown(옛 앱) | null(브라우저·시간 초과)
export const nativeWatch=async(m:{lat:number;lng:number;label:string;on:boolean})=>call('watch',{lat:Math.round(m.lat*1000)/1000,lng:Math.round(m.lng*1000)/1000,label:m.label.slice(0,40),on:m.on},3000);
