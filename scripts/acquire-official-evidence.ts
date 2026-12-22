import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { distanceMeters, validPoint } from '../src/domain/routing';
import type { UnderpassInventory } from '../src/domain/routeInventory';

const app = resolve(dirname(fileURLToPath(import.meta.url)),'..'), root = resolve(app,'../../..');
const stamp = new Date().toISOString().replace(/[:.]/g,'-');
const out = resolve(root,'03_데이터_원본/거제_추가확보',stamp);
await mkdir(out,{recursive:true});
const download = 'https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003647346&fileDetailSn=1&insertDataPrcus=N';
const catalog = 'https://www.data.go.kr/data/15081955/fileData.do';
let bytes:Buffer, acquisition:'downloaded'|'preserved-original', failure:string|undefined;
try {
  const response = await fetch(download,{signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('HTTP '+response.status);
  bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 10000 || bytes.length > 10000000 || bytes.subarray(0,300).toString().includes('<html')) throw new Error('CSV 응답 아님');
  acquisition = 'downloaded';
} catch (error) {
  failure = error instanceof Error ? error.message : '다운로드 실패';
  bytes = await readFile(resolve(root,'03_데이터_원본/거제_시범지역_2026-09-06/national_tunnels_20251231.csv'));
  if (createHash('sha256').update(bytes).digest('hex') !== 'b6dc7f69033913dd1fe60471c9532d8b96009bbe471d5027a3e62ece129d8f68') throw new Error('보존 원본 해시 불일치');
  acquisition = 'preserved-original';
}
const hash = createHash('sha256').update(bytes).digest('hex');
const decoded = new TextDecoder('utf-8',{fatal:false}).decode(bytes);
const contents = decoded.includes('터널명') ? decoded : new TextDecoder('euc-kr').decode(bytes);
const rows:Record<string,string>[] = parse(contents,{columns:true,skip_empty_lines:true,bom:true,trim:true});
if (!rows.length || !Object.hasOwn(rows[0],'터널명')) throw new Error('컬럼 정의가 바뀌었습니다. 자동 적용 중단');
const geoje = rows.filter(row => row['시군구명'] === '거제시' && row['터널종류'] === '지하차도');
const inventory:UnderpassInventory = {version:1,region:'거제시',complete:false,sourceUrl:catalog,referenceDate:geoje.map(r=>r['데이터기준일자']).sort()[0],retrievedAt:new Date().toISOString(),sourceSha256:hash,items:[]};
const quarantined:unknown[] = [];
for (const row of geoje) {
  const start = {lat:Number(row['터널시작점위도']),lng:Number(row['터널시작점경도'])}, end = {lat:Number(row['터널종료점위도']),lng:Number(row['터널종료점경도'])};
  const length = Number(row['터널연장']), chord = distanceMeters(start,end);
  if (!validPoint(start) || !validPoint(end) || !(length>0)) {quarantined.push(row);continue;}
  const quality = chord < 1 ? 'coincident-endpoints' : Math.abs(chord-length)>Math.max(40,length*.5) ? 'length-conflict' : 'endpoint-approximation';
  inventory.items.push({id:'molit-'+createHash('sha256').update(JSON.stringify([row['터널명'],start,end])).digest('hex').slice(0,12),name:row['터널명'],start,end,registeredLengthM:length,quality});
}
if (!inventory.items.length) throw new Error('거제시 지하차도 자료 없음: 자동 적용 중단');
await writeFile(resolve(out,'national-tunnels.csv'),bytes);
await writeFile(resolve(out,'provenance.json'),JSON.stringify({catalog,download,acquisition,failure,sha256:hash,bytes:bytes.length,retrievedAt:inventory.retrievedAt,license:'공공누리 제1유형(출처표시)',referenceDate:inventory.referenceDate,nationalRecords:rows.length,geojeUnderpasses:geoje.length,quarantined,notes:['침수 정답·현재 통제·전체 목록·실제 중심선이 아님','연장 불일치와 동일 끝점은 수동 검토 필요']},null,2));
await writeFile(resolve(app,'public/data/underpass-inventory.v1.json'),JSON.stringify(inventory,null,2));
console.log(JSON.stringify({acquisition,records:rows.length,geojeUnderpasses:inventory.items.length,qualityFlags:inventory.items.filter(i=>i.quality!=='endpoint-approximation').map(i=>({name:i.name,quality:i.quality})),quarantined:quarantined.length,out}));
