import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(app,'../../..');
const processed=resolve(root,'04_데이터_가공/거제_시범지역_2026-09-06'),raw=resolve(root,'03_데이터_원본/거제_시범지역_2026-09-06');
const manifest=JSON.parse(await readFile(resolve(processed,'file_manifest.json'),'utf8'));
const integrity=[];
for(const item of manifest.files) {
  const path=resolve(root,item.path);if(!path.startsWith(root+ (process.platform==='win32'?'\\':'/')))throw new Error('범위 밖 매니페스트 경로');
  const bytes=await readFile(path).catch(()=>null);
  integrity.push({file:item.path,match:!!bytes&&createHash('sha256').update(bytes).digest('hex')===item.sha256});
}
const timeSeries=[];
for(const file of (await readdir(processed)).filter(f=>f.endsWith('_normalized.json'))) {
  const data=JSON.parse(await readFile(resolve(processed,file),'utf8'));
  const original=JSON.parse(await readFile(resolve(raw,data.sourceFile),'utf8'));
  const originalRows=new Map(original.content.map((r:any)=>[r.ymdhm,r]));
  let mismatches=0;
  for(const row of data.observations){const r:any=originalRows.get(row.timeRaw),v=r?.[row.variable];const expected=v===undefined||v===null||String(v).trim()===''?null:Number(v);if(!r||((expected===null||!Number.isFinite(expected))?null:expected)!==row.value)mismatches++;}
  timeSeries.push({file,rows:data.observations.length,mismatches,missing:data.observations.filter((r:any)=>r.value===null).length});
}
const tunnels=JSON.parse(await readFile(resolve(processed,'tunnels_quality.json'),'utf8'));
const shelters=JSON.parse(await readFile(resolve(processed,'shelters_geoje.geojson'),'utf8'));
const result={generatedAt:new Date().toISOString(),integrity,timeSeries,
  findings:[
    {severity:'info',finding:'2024 독봉교 수위 577개 모두 결측. 0으로 보정하지 않음.'},
    {severity:'limitation',finding:'RF 누적 정의 미확인: 시간당 강수 점수에 미사용.'},
    {severity:'limitation',finding:'실시간 인근 수위는 관측 표시용. 동일 유역 연결 미확인 시 위험점수에서 제외.'},
    {severity:'limitation',finding:'일강수는 사건 배경자료. 1시간 강수나 도로 침수심으로 해석하지 않음.'},
    {severity:'warning',finding:'장평지하차도 등록길이 54.9m / 좌표 직선 233.5m 불일치. 경로와의 끝점 근접만 검토하며 불일치 선을 실제 통제구간·침수도형으로 사용하지 않음.'},
    {severity:'limitation',finding:'임시주거시설은 등록 정원·주소. 실시간 개방 여부·빈자리·과거 존재 미확인.'},
    {severity:'limitation',finding:'현재 시설/지도와 과거 관측의 시점이 다름. 역사적 도로망과 동일하다고 사용하지 않음.'},
    {severity:'limitation',finding:'침수/비침수 공간·시각 정답 미확보. 실제 예측 정확도·통행 안전성은 미검증.'},
  ],shelterCount:shelters.features.length,tunnelFlags:tunnels.flagged};
const out=resolve(root,'07_검증_보고서/데이터감사_'+new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(out,{recursive:true});
await writeFile(resolve(out,'데이터_출처_대조.json'),JSON.stringify(result,null,2));
await writeFile(resolve(app,'public/data/data-audit.json'),JSON.stringify(result));
console.log(JSON.stringify({files:integrity.length,hashMismatch:integrity.filter(r=>!r.match),timeSeries,flags:tunnels.flagged}));
if(integrity.some(r=>!r.match)||timeSeries.some(r=>r.mismatches))process.exitCode=1;
