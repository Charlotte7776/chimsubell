import { spawnSync } from 'node:child_process';
import { readdir,writeFile,mkdir } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const startedAt=new Date().toISOString();
const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(app,'../../..'),out=resolve(root,'07_검증_보고서/회귀검증_'+startedAt.replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const tests=(await readdir(resolve(app,'tests'))).filter(f=>f.endsWith('.test.ts')).map(f=>'tests/'+f);
const checks=[
  {name:'build',command:process.platform==='win32'?'cmd.exe':'npm',args:process.platform==='win32'?['/d','/s','/c','npm run build']:['run','build']},
  {name:'typecheck',args:['node_modules/typescript/bin/tsc','--noEmit']},
  {name:'regression',args:['--import','tsx','--test',...tests]},
];
const results=[];
for(const c of checks){const run=spawnSync(c.command??process.execPath,c.args,{cwd:app,encoding:'utf8',windowsHide:true,timeout:120000});const log=(run.stdout??'')+'\n'+(run.stderr??'');await writeFile(resolve(out,c.name+'.log'),log);const count=(name:string)=>{const match=log.match(new RegExp('(?:ℹ |# )'+name+' (\\d+)'));return match?Number(match[1]):null;};results.push({name:c.name,exitCode:run.status,passed:run.status===0,...(c.name==='regression'?{tests:count('tests'),pass:count('pass'),fail:count('fail'),skipped:count('skipped')}:{}),...(run.error?{error:run.error.message}:{})});}
await writeFile(resolve(out,'회귀테스트_실행결과.json'),JSON.stringify({startedAt,finishedAt:new Date().toISOString(),longRunningVerificationStarted:false,physicalPhoneTestsPerformed:false,results,scope:'Build/typecheck/automated regression only. Synthetic scenarios are not real-world flood accuracy or route-safety evidence.'},null,2));
console.log(JSON.stringify({out,results}));if(results.some(r=>!r.passed))process.exitCode=1;
