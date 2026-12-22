import {test} from 'node:test';import assert from 'node:assert/strict';
import {createMapLoader} from '../src/services/mapLoader';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function originals(){return {window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};}
test('existing SDK load exception is sanitized and retryable',async()=>{
 const old=originals();try{let call=0;(globalThis as any).window={kakao:{maps:{load(cb:()=>void){if(++call===1)throw Error('synthetic-private-detail');cb();}}}};const load=createMapLoader(100);await assert.rejects(load(),e=>e instanceof Error&&e.message==='지도 설정을 확인해 주세요.');assert.equal(await load(),(globalThis as any).window.kakao.maps);assert.equal(call,2);}finally{Object.assign(globalThis,old);}
});
test('asynchronous SDK script onload exception does not escape the loader',async()=>{
 const old=originals();try{let script:any,removed=0;(globalThis as any).window={};(globalThis as any).document={createElement:()=>({remove(){removed++;}}),head:{appendChild(s:any){script=s;}}};globalThis.fetch=async()=>new Response(JSON.stringify({kakaoMapKey:'synthetic-only'}));const promise=createMapLoader(100)();await flush();(globalThis as any).window.kakao={maps:{load(){throw Error('synthetic-private-detail');}}};assert.doesNotThrow(()=>script.onload());await assert.rejects(promise,/지도 설정을 확인/);assert.equal(removed,1);assert.equal(script.onload,null);assert.equal(script.onerror,null);}finally{Object.assign(globalThis,old);}
});
for(const key of [null,{},12,'',' '.repeat(3),'a'.repeat(257)])test('invalid map config is rejected before adding any SDK script: '+JSON.stringify(key).slice(0,25),async()=>{
 const old=originals();try{let scripts=0;(globalThis as any).window={};(globalThis as any).document={createElement(){scripts++;return {};},head:{appendChild(){scripts++;}}};globalThis.fetch=async()=>new Response(JSON.stringify({kakaoMapKey:key}));await assert.rejects(createMapLoader(100)(),/지도를 불러올 수/);assert.equal(scripts,0);}finally{Object.assign(globalThis,old);}
});
test('missing SDK load method rejects promptly rather than waiting for the deadline',async()=>{const old=originals();try{(globalThis as any).window={kakao:{maps:{}}};await assert.rejects(createMapLoader(100)(),/지도 설정을 확인/);}finally{Object.assign(globalThis,old);}});
test('late ready callback after timeout cannot resolve a failed attempt',async()=>{const old=originals();try{let late:(()=>void)|undefined;(globalThis as any).window={kakao:{maps:{load(cb:()=>void){late=cb;}}}};const load=createMapLoader(10),first=load();await assert.rejects(first,/시간이 초과/);late!();(globalThis as any).window.kakao.maps.load=(cb:()=>void)=>cb();assert.equal(await load(),(globalThis as any).window.kakao.maps);}finally{Object.assign(globalThis,old);}});
