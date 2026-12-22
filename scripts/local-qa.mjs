import {spawn} from 'node:child_process';import {readdir,writeFile} from 'node:fs/promises';
const tests=(await readdir('tests')).filter(f=>f.endsWith('.test.ts')).map(f=>'tests/'+f);
const output='../../../output/shelter-code-match-20261021/';
for(const concurrency of [1]){
 const run=concurrency+'-'+Date.now();let log='';const code=await new Promise(resolve=>{const p=spawn(process.execPath,['--import','tsx','--test','--test-reporter=tap','--test-concurrency='+concurrency,...tests],{stdio:['ignore','pipe','pipe']});p.stdout.on('data',b=>log+=b);p.stderr.on('data',b=>log+=b);p.on('close',resolve);});
 await writeFile(output+'regression-'+run+'.log',log);console.log(JSON.stringify({run,exitCode:code,summary:log.split('\n').filter(l=>/tests |pass |fail |duration_ms|✖/.test(l)).slice(-15)}));if(code){process.exitCode=1;break;}
}
