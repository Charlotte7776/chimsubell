import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startBackgroundRefresh} from '../src/services/backgroundRefresh';
import {createMapLoader} from '../src/services/mapLoader';

const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('background tick waits for a slow request, survives failure and stops cleanly',async()=>{
  let tick:()=>void, calls=0, paused=false, settle:()=>void, cancelled=false;
  const stop=startBackgroundRefresh(async()=>{calls++;await new Promise<void>(r=>settle=r);if(calls===1)throw new Error('synthetic timeout');},()=>paused,120000,
    ((callback:any)=>{tick=callback;return 1;}) as any,(()=>{cancelled=true;}) as any);
  tick!();await flush();tick!();tick!();await flush();assert.equal(calls,1);
  settle!();await flush();paused=true;tick!();await flush();assert.equal(calls,1);
  paused=false;tick!();await flush();assert.equal(calls,2);
  stop();settle!();await flush();tick!();await flush();assert.equal(calls,2);assert.ok(cancelled);
});

test('a manual request, hidden tab or offline state prevents background work',async()=>{
  let tick:()=>void, calls=0, hidden=false, offline=false, manual=true;
  const stop=startBackgroundRefresh(async()=>{calls++;},()=>hidden||offline||manual,120000,((cb:any)=>{tick=cb;return 1;}) as any,(()=>{}) as any);
  tick!();await flush();assert.equal(calls,0);
  manual=false;hidden=true;tick!();await flush();assert.equal(calls,0);
  hidden=false;offline=true;tick!();await flush();assert.equal(calls,0);
  offline=false;tick!();await flush();assert.equal(calls,1);stop();
});

test('map config timeout is bounded and a retry can load the SDK',async()=>{
  const original={fetch:globalThis.fetch,window:globalThis.window,document:globalThis.document};
  let calls=0, aborts=0;
  try{
    (globalThis as any).window={};
    (globalThis as any).document={createElement:()=>({remove(){}}),head:{appendChild(script:any){(globalThis as any).window.kakao={maps:{load:(cb:()=>void)=>cb()}};script.onload();}}};
    globalThis.fetch=async(_url,options)=>{calls++;if(calls===1)return new Promise<Response>((_r,reject)=>options!.signal!.addEventListener('abort',()=>{aborts++;reject(new Error('aborted'));}));return new Response(JSON.stringify({kakaoMapKey:'synthetic-test-key'}));};
    const load=createMapLoader(20), first=load();assert.equal(load(),first);
    await assert.rejects(first,/시간이 초과/);assert.equal(aborts,1);
    const maps=await load();assert.equal(maps,(globalThis as any).window.kakao.maps);assert.equal(calls,2);
    assert.equal(await load(),maps);assert.equal(calls,2);
  }finally{Object.assign(globalThis,original);}
});

test('SDK ready callback and download stalls both timeout and remove failed scripts',async()=>{
  const original={fetch:globalThis.fetch,window:globalThis.window,document:globalThis.document};
  let removed=0;
  try{
    (globalThis as any).window={};
    (globalThis as any).document={createElement:()=>({remove(){removed++;}}),head:{appendChild(){}}};
    globalThis.fetch=async()=>new Response(JSON.stringify({kakaoMapKey:'synthetic-test-key'}));
    await assert.rejects(createMapLoader(20)(),/시간이 초과/);assert.equal(removed,1);
    (globalThis as any).window.kakao={maps:{load(){}}};
    await assert.rejects(createMapLoader(20)(),/시간이 초과/);
  }finally{Object.assign(globalThis,original);}
});
