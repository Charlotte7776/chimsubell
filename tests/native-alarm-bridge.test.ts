// 11-12 안드로이드 앱 알림 브리지: 앱 안에서는 기존 위험 알림이 앱 알림창으로 간다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasNativeAlarm,nativeNotify,nativePermission,requestNativePermission} from '../src/components/nativeAlarmBridge';
import {alarmPermissionLabel,enableDangerAlarm,refreshAlarmPermission,showSystemNotification} from '../src/components/dangerAlarmRuntime';
import {dangerAlarmMessage} from '../src/domain/dangerAlarm';

type Sent={id:string;type:string;title?:string;body?:string;tag?:string;synthetic?:boolean};
function fakeApp(state:{permission:string;onRequest?:string;notify?:string}){
  const sent:Sent[]=[];
  const port={onmessage:null as null|((e:{data:string})=>void),postMessage(data:string){const m=JSON.parse(data) as Sent;sent.push(m);
    const result=m.type==='permission'?state.permission:m.type==='request'?(state.permission=state.onRequest??state.permission):m.type==='notify'?(state.notify??(state.permission==='granted'?'sent':'failed')):'unknown';
    setTimeout(()=>port.onmessage?.({data:JSON.stringify({id:m.id,result})}),1);}};
  (globalThis as any).ChimsubellNative=port;return sent;
}
const leave=()=>{delete (globalThis as any).ChimsubellNative;};

test('outside the app there is no bridge and the browser path is untouched',async()=>{
  leave();assert.equal(hasNativeAlarm(),false);assert.equal(await nativePermission(),null);
  assert.equal(await showSystemNotification(dangerAlarmMessage({address:'x',synthetic:true})),false,'Node에는 Notification 이 없다');
});

test('inside the app: permission, request and notify go through the bridge with matching ids',async()=>{
  const sent=fakeApp({permission:'default',onRequest:'granted'});
  try{
    assert.equal(hasNativeAlarm(),true);
    assert.equal(await refreshAlarmPermission(),'default');
    const r=await enableDangerAlarm();
    assert.equal(r.permission,'granted');assert.equal(r.tested,true,'허용 직후 시험 알림');
    const ok=await showSystemNotification(dangerAlarmMessage({address:'경상남도 거제시 고현동',synthetic:false}));
    assert.equal(ok,true);
    const notify=sent.filter(s=>s.type==='notify');
    assert.equal(notify.length,2);assert.match(notify[1].title!,/침수 위험/);assert.match(notify[1].body!,/공식 재난문자가 아닙니다/);assert.equal(notify[1].synthetic,false);
    assert.equal(new Set(sent.map(s=>s.id)).size,sent.length,'요청마다 다른 id');
  }finally{leave();}
});

test('denied in the app points to the phone settings, and a silent bridge times out instead of hanging',async()=>{
  fakeApp({permission:'denied'});
  try{
    assert.equal(await requestNativePermission(),'denied');
    assert.match(alarmPermissionLabel('denied'),/설정 → 애플리케이션 → 침수벨/);
    assert.equal(await nativeNotify({title:'t',body:'b',tag:'x',synthetic:true}),false);
  }finally{leave();}
  (globalThis as any).ChimsubellNative={onmessage:null,postMessage(){/* 응답 없음 */}};
  try{const t=Date.now();assert.equal(await nativePermission(),null);assert.ok(Date.now()-t>=7900,'8초 뒤 포기');}finally{leave();}
});
