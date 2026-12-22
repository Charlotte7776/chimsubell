import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { resolve } from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import { readLiveStream } from '../src/services/liveStream';
import type { LiveUpdate } from '../src/types';
test('production server serves all screens, missing keys fail closed, API errors are JSON',async()=>{
  const isolatedCache=await mkdtemp(resolve(tmpdir(),'rainpath-server-integration-'));
  const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=(socket.address() as any).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const child=spawn(process.execPath,['server.mjs','--production'],{cwd:resolve('.'),env:{...process.env,PORT:String(port),NODE_ENV:'production',CACHE_DIR:isolatedCache,OPERATIONS_DIR:isolatedCache,RAINPATH_OPERATOR_TOKEN:'',KMA_SERVICE_KEY:'',KMA_API_HUB_AUTH_KEY:'',HRFCO_SERVICE_KEY:'',SAFETYDATA_SERVICE_KEY:'',KAKAO_REST_API_KEY:'',VITE_KAKAO_MAP_KEY:'',UTIC_SERVICE_KEY:''},stdio:['ignore','pipe','pipe'],windowsHide:true});
  const base=`http://127.0.0.1:${port}`;
  try {
    let ready=false;
    for(let i=0;i<40;i++){try{const r=await fetch(base+'/api/health',{signal:AbortSignal.timeout(500)});if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
    assert.equal(ready,true,'isolated production server must start');
    for(const path of ['/','/dashboard','/replay','/incident-replay','/validation','/demo']){const response=await fetch(base+path);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-cache');assert.match(await response.text(),/id="root"/);}
    const entryHtml=await fetch(base+'/').then(r=>r.text()),entryPath=entryHtml.match(/<script[^>]+src="([^"]+)"/)?.[1];assert.ok(entryPath);
    const entry=await fetch(base+entryPath);assert.equal(entry.status,200);assert.match(entry.headers.get('cache-control')??'',/max-age=31536000, immutable/);
    for(const path of ['/assets/missing-fixture-12345678.js','/data/missing-fixture.json']){const missing=await fetch(base+path);assert.equal(missing.status,404);assert.doesNotMatch(await missing.text(),/id="root"/);}
    const sw=await fetch(base+'/sw.js');assert.equal(sw.status,200);assert.match(sw.headers.get('content-type')||'',/javascript/);assert.match(await sw.text(),/self.addEventListener/);
    const manifest=await fetch(base+'/manifest.webmanifest');assert.equal(manifest.status,200);const installation=await manifest.json();assert.ok(installation.name);
    for(const asset of installation.icons){const response=await fetch(base+asset.src);assert.equal(response.status,200);assert.match(response.headers.get('content-type')??'',/image\/png/);const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');}
    const icon=await fetch(base+'/rainpath-icon.svg');assert.equal(icon.status,200);assert.match(await icon.text(),/<svg/);
    const bad=await fetch(base+'/api/live?lat=0&lng=0');assert.equal(bad.status,400);assert.equal((await bad.json()).ok,false);
    const live=await fetch(base+'/api/live?lat=34.8806&lng=128.6211').then(r=>r.json());assert.equal(live.weather.ok,false);assert.equal(live.traffic.ok,false);assert.equal(live.risk.score,null);assert.equal(live.risk.level,'판단 보류');
    const updates:LiveUpdate[]=[];
    await readLiveStream(await fetch(base+'/api/live?lat=34.8806&lng=128.6211&stream=1'),{lat:34.8806,lng:128.6211},value=>updates.push(value));
    assert.equal(updates[0].type,'start');assert.equal(updates.at(-1)?.type,'complete');assert.equal(updates.filter(value=>value.type==='source').length,6);
    const badStream=await fetch(base+'/api/live?lat=0&lng=0&stream=1');assert.equal(badStream.status,400);assert.match(badStream.headers.get('content-type')??'',/json/);
    const route=await fetch(base+'/api/directions?origin=128.6185,34.8772&destination=128.624,34.886');assert.equal(route.status,400);const failure=await route.json();assert.equal(failure.ok,false);assert.equal(failure.path,undefined);
    const report=await fetch(base+'/data/validation-demo.json').then(r=>r.json());assert.ok(report.report.synthetic.labeled>0);assert.equal(report.report.actual.recall,null);
    const inventory=await fetch(base+'/data/underpass-inventory.v1.json').then(r=>r.json());assert.equal(inventory.region,'거제시');assert.equal(inventory.items.length,8);
    for(const path of ['/operations','/?screen=report'])assert.match(await fetch(base+path).then(r=>r.text()),/id="root"/);
    const community=await fetch(base+'/api/community?lat=34.8806&lng=128.6211').then(r=>r.json());assert.equal(community.reviewEnabled,false);assert.deepEqual(community.hazards,[]);
    let limited=false;
    for(let i=0;i<37;i++){const r=await fetch(base+'/api/live?lat=0&lng=0&stream=1');if(r.status===429){limited=true;assert.equal(r.headers.get('retry-after'),'60');assert.match(r.headers.get('content-type')??'',/json/);break;}}
    assert.equal(limited,true,'stream and JSON live queries share the original request limit');
  }finally{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited.catch(()=>{});}await rm(isolatedCache,{recursive:true,force:true});}
});
