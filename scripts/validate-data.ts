import { writeFile, mkdir } from 'node:fs/promises';
import { resolve,dirname,basename } from 'node:path';
import {createHash} from 'node:crypto';
import { ingestManifest } from './lib/ingestion';
import {boundedInput} from './lib/intakeFiles';
import { assertBundle, evaluateExperiment, reportMarkdown } from '../src/validation/evaluation';

const args=process.argv.slice(2);
const supported=['--manifest','--normalized','--experiment','--out'];
for(let i=0;i<args.length;i+=2)if(!supported.includes(args[i])||!args[i+1]||args[i+1].startsWith('--')||args.indexOf(args[i])!==i)throw new Error('입력 옵션 이름·중복·값을 확인하세요.');
const option=(name:string)=>{const index=args.indexOf(name);return index>=0?args[index+1]:undefined;};
const manifest=option('--manifest'),normalized=option('--normalized'),experiment=option('--experiment'),out=option('--out');
if((!manifest&&!normalized)||(manifest&&normalized)||!out)throw new Error('manifest 또는 normalized 중 하나만 지정하고 새 결과 폴더를 선택하세요.');
const normalizedBytes=normalized?await boundedInput(resolve(normalized),100*1024*1024):null;
const bundle=manifest?await ingestManifest(resolve(manifest)):JSON.parse(normalizedBytes!.toString('utf8').replace(/^\uFEFF/,''));
assertBundle(bundle);
// Evaluate before writing anything; a bad experiment must not leave a half report.
const experimentBytes=experiment?await boundedInput(resolve(experiment),20*1024*1024):null;
const report=experiment?evaluateExperiment(bundle,JSON.parse(experimentBytes!.toString('utf8').replace(/^\uFEFF/,''))):null;
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const normalizedText=JSON.stringify(bundle,null,2);
await mkdir(dirname(resolve(out)),{recursive:true});
// Reserve one entirely new run folder. Never mix newly normalized rows into old reports.
await mkdir(resolve(out));
await writeFile(resolve(out,'run-status.json'),JSON.stringify({stage:'writing',startedAt:new Date().toISOString()}),{flag:'wx'});
try{
// wx prevents replacing a previous validation run or provenance by accident.
await writeFile(resolve(out,'normalized.json'),normalizedText,{flag:'wx'});
await writeFile(resolve(out,'quarantine.json'),JSON.stringify(bundle.rejected,null,2),{flag:'wx'});
if(report) {
  await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2),{flag:'wx'});
  await writeFile(resolve(out,'report.md'),reportMarkdown(report),{flag:'wx'});
  const escape=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  await writeFile(resolve(out,'report.html'),`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RainPath 검증 결과</title><style>body{font:16px/1.7 system-ui;max-width:1000px;margin:40px auto;padding:20px;color:#172d42;background:#f4f7fb}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:32px;border-radius:16px}</style><pre>${escape(reportMarkdown(report))}</pre></html>`,{flag:'wx'});
  console.log(JSON.stringify({records:bundle.records.length,rejected:bundle.rejected.length,actual:report.actual,synthetic:report.synthetic,routeSummary:report.routeSummary}));
} else console.log(JSON.stringify({records:bundle.records.length,rejected:bundle.rejected.length}));
const receipt={version:1,completedAt:new Date().toISOString(),input:manifest?{kind:'manifest',file:bundle.intake!.manifestFile,sha256:bundle.intake!.manifestSha256}:{kind:'normalized',file:basename(normalized!),sha256:sha(normalizedBytes!)},experiment:experimentBytes?{file:basename(experiment!),sha256:sha(experimentBytes)}:null,normalizedSha256:sha(normalizedText),sourceFiles:bundle.files,acceptedRecords:bundle.records.length,rejectedRows:bundle.rejected.length,declarations:{synthetic:bundle.records.filter(r=>r.synthetic).length,actual:bundle.records.filter(r=>!r.synthetic).length,verified:bundle.records.filter(r=>r.verified).length,reviewOnlyTime:bundle.records.filter(r=>r.timePrecision!=='exact').length},gate:bundle.rejected.length?'quarantine-review-required':'normalization-completed',notice:'형식·출처 해시 검증 결과입니다. verified는 입력 선언이며 기관의 정확성 인증이 아닙니다. 실자료/합성 및 정답 확보 여부를 별도로 확인하세요.'};
const receiptText=JSON.stringify(receipt,null,2);await writeFile(resolve(out,'intake-receipt.json'),receiptText,{flag:'wx'});
await writeFile(resolve(out,'run-status.json'),JSON.stringify({stage:'completed',completedAt:new Date().toISOString(),acceptedRecords:bundle.records.length,rejectedRows:bundle.rejected.length,evaluated:!!report,resultsWithQuarantine:bundle.rejected.length>0,intakeReceiptSha256:sha(receiptText)},null,2));
}catch(error){await writeFile(resolve(out,'run-status.json'),JSON.stringify({stage:'failed',reportComplete:false},null,2)).catch(()=>{});throw error;}
if(bundle.rejected.length)process.exitCode=2;
