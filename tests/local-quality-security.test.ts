import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {createOperationsRouter} from '../src/server/operationsRouter';
import {OperationsStore} from '../src/server/operationsStore';

test('unexpected operation errors return a safe service error, not backend details',async()=>{
  const marker='synthetic-private-note-C:\\private-fixture\\operations.json';
  const fake={publicSnapshot:async()=>{throw new Error(marker);}} as unknown as OperationsStore;
  const app=express();app.use('/api',createOperationsRouter(fake,{publicOrigin:'https://synthetic.invalid'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/community?lat=34.88&lng=128.62`);
    const body=await response.text();
    assert.equal(response.status,503);assert.doesNotMatch(body,/synthetic-private-note|private-fixture|operations\.json/);
    assert.equal(response.headers.get('cache-control'),'no-store');
  }finally{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}
});
