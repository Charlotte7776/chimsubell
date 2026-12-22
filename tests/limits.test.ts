import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DailyBudget, RequestWindow, upstreamDailyLimits } from '../src/server/limits';

test('request window separates clients and endpoints and expires', () => {
  const guard = new RequestWindow();
  assert.equal(guard.allow('a:live', 1, 0), true);
  assert.equal(guard.allow('a:live', 1, 1), false);
  assert.equal(guard.allow('a:directions', 1, 1), true);
  assert.equal(guard.allow('b:live', 1, 1), true);
  assert.equal(guard.allow('a:live', 1, 60_000), true);
});
test('daily budget serializes concurrent calls, survives restart and resets at KST midnight', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rainpath-budget-'));
  const path = join(directory, 'counts.json');
  let now = Date.parse('2026-10-13T14:59:59Z');
  const limits = { ...upstreamDailyLimits, directions: 2 };
  try {
    const budget = new DailyBudget(path, limits, () => now);
    const result = await Promise.allSettled([budget.reserve('directions'), budget.reserve('directions'), budget.reserve('directions')]);
    assert.equal(result.filter(item => item.status === 'fulfilled').length, 2);
    const restarted = new DailyBudget(path, limits, () => now);
    await assert.rejects(restarted.reserve('directions'), /일일 호출 제한/);
    now += 1000;
    await restarted.reserve('directions');
    await writeFile(path, 'corrupt');
    await assert.rejects(new DailyBudget(path, limits).reserve('weather'), /외부 API 호출을 보류/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

for(const data of [{day:'2026-02-30',counts:{}},{day:'2026-13-01',counts:{}},{day:'2026-10-18',counts:[]},{day:'2026-10-19',counts:{weather:5}}])
test('malformed or future budget ledger fails closed without erasing counts: '+JSON.stringify(data),async()=>{
  const directory=await mkdtemp(join(tmpdir(),'rainpath-budget-invalid-')),path=join(directory,'counts.json'),raw=JSON.stringify(data);
  try{await writeFile(path,raw);await assert.rejects(new DailyBudget(path,upstreamDailyLimits,()=>Date.parse('2026-10-18T01:00:00Z')).reserve('weather'),/외부 API 호출을 보류/);assert.equal(await readFile(path,'utf8'),raw);}
  finally{await rm(directory,{recursive:true,force:true});}
});
test('a running budget never resets quota when the host clock moves backwards',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'rainpath-budget-clock-')),path=join(directory,'counts.json');let now=Date.parse('2026-10-18T01:00:00Z');
  try{const budget=new DailyBudget(path,{...upstreamDailyLimits,weather:1},()=>now);await budget.reserve('weather');const raw=await readFile(path,'utf8');now-=86400000;await assert.rejects(budget.reserve('weather'),/외부 API 호출을 보류/);assert.equal(await readFile(path,'utf8'),raw);now+=86400000;await assert.rejects(budget.reserve('weather'),/일일 호출 제한/);}
  finally{await rm(directory,{recursive:true,force:true});}
});
