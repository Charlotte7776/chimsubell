import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import { auditUnderpassEvidence } from '../src/validation/roadEvidenceAudit';

const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(app,'../../..');
if(!process.argv[2])throw new Error('조사 결과 출력 폴더를 명시하세요.');
const out=resolve(process.argv[2]);await mkdir(out,{recursive:true});
const rawPath=resolve(root,'03_데이터_원본/거제_시범지역_2026-09-06/national_tunnels_20251231.csv');
const raw=await readFile(rawPath),sourceHash=createHash('sha256').update(raw).digest('hex');
const rows=parse(raw.toString('utf8'),{columns:true,bom:true,skip_empty_lines:true}) as Record<string,string>[];
const geoje=rows.filter(row=>row['시군구명']?.trim()==='거제시'&&row['터널종류']?.trim()==='지하차도');
const inventory=JSON.parse(await readFile(resolve(app,'public/data/underpass-inventory.v1.json'),'utf8'));
const items=auditUnderpassEvidence(inventory,geoje);
// Public catalogue documents only: no login, cookies, keys or provider API calls.
const sources=[
  {id:'its-node-link',url:'https://www.its.go.kr/nodelink/nodelinkStatus?service=inquiryNodelink'},
  {id:'molit-underpass',url:'https://www.data.go.kr/data/15081955/fileData.do'},
  {id:'ngii-hd-road',url:'https://www.data.go.kr/data/15059912/fileData.do'},
];
const reachability=await Promise.all(sources.map(async source=>{
  try {
    const response=await fetch(source.url,{signal:AbortSignal.timeout(15000)});
    const document=await response.text();
    if(document.length>4_000_000)throw new Error('oversized');
    const title=document.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g,' ').trim();
    return {...source,httpStatus:response.status,contentType:response.headers.get('content-type'),bytes:Buffer.byteLength(document),title,
      documentSha256:createHash('sha256').update(document).digest('hex'),datasetAcquired:false};
  } catch(error) {return {...source,status:error instanceof Error&&/timeout|abort/i.test(error.name)?'timeout':'connection_failed',datasetAcquired:false};}
}));
const result={checkedAt:new Date().toISOString(),scope:'Offline source-row audit plus public catalogue research; no production/server/soak changes',
  source:{path:rawPath,sha256:sourceHash,hashMatchesStoredInventory:sourceHash===inventory.sourceSha256,rows:rows.length,geojeUnderpasses:geoje.length,referenceDate:inventory.referenceDate,
    sourceUrl:inventory.sourceUrl,license:'KOGL Type 1, as stated by official catalogue on 2026-10-17'},
  items,sourceMismatchCount:items.filter(item=>!item.sourceMatches).length,lengthConflictNames:items.filter(item=>item.lengthConflict).map(item=>item.name),
  roadCentrelineFeaturesAcquired:0,officialClosureGeometryAcquired:0,inventoryCoverageComplete:false,
  sources:reachability,
  nextAcquisition:[
    '민관협력 플랫폼 연계로 거제 고현·장평 표준노드링크 또는 도로중심선 원본과 메타데이터 요청',
    '링크 ID, 시작·종료 노드, 일방통행·진행방향, 회전 제한, 좌표계 EPSG, 기준일·갱신일·이용조건 확인',
    '지하차도 실제 진입·진출점과 도로 링크 ID, 통제 시작·해제 시각과 공식 선·면 도형 확보',
    '장평지하차도 원본 좌표와 54.9m 연장의 적용 구간 확인; 추정 좌표로 보정하지 않음',
    'NGII 정밀도로지도는 공식 안내상 로그인·대용량 전송 소프트웨어 필요; 별도 가입·설치하지 않고 거제 제공 범위 및 플랫폼 연계 가능 여부 확인',
  ],
  boundaries:{dataCorrected:false,liveRoutingChanged:false,productionDeployed:false,providerApiRequests:0,newAccountsOrKeys:false,formalRequestsSubmitted:false}};
await writeFile(resolve(out,'road-investigation.json'),JSON.stringify(result,null,2));
const escape=(value:unknown)=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const table=items.map(item=>`<tr><td>${escape(item.name)}</td><td>${item.registeredLengthM}</td><td>${item.endpointDistanceM}</td><td>${item.sourceMatches?'일치':'불일치'}</td><td>${escape(item.decision)}</td></tr>`).join('');
await writeFile(resolve(out,'도로자료_조사결과.html'),`<!doctype html><html lang="ko"><meta charset="utf-8"><title>RainPath 거제 도로자료 조사</title><style>body{font:16px/1.7 'Malgun Gothic',sans-serif;max-width:1080px;margin:48px auto;padding:0 24px;color:#19334b}h1,h2{color:#123e69}table{border-collapse:collapse;width:100%}td,th{padding:12px;border:1px solid #d6e0e9;text-align:left}small{color:#5c6d7e}.warn{background:#fff2d8;padding:18px;border-radius:12px}a{color:#175a9e}</style><h1>RainPath · 거제 도로자료 조사</h1><p>2026-10-17 · 운영 서버와 장시간 검증 변경 없음</p><h2>원자료 대조</h2><p>전국 CSV ${rows.length}행 중 거제 지하차도 ${geoje.length}건. 저장 목록과 좌표·연장을 재대조했습니다. 원본 해시 일치: ${result.source.hashMatchesStoredInventory}. 좌표/연장 변환 불일치 ${result.sourceMismatchCount}건.</p><table><thead><tr><th>시설</th><th>등록 연장(m)</th><th>끝점 직선(m)</th><th>원본 대조</th><th>검토 결과</th></tr></thead><tbody>${table}</tbody></table><p class="warn">장평지하차도 불일치는 현재 원본에도 존재합니다. 어느 값이 맞는지는 확인되지 않았으며 임의로 수정하지 않았습니다. 나머지 자료도 도로중심선·실제 출입구·현재 통제 도형이 아닙니다. 공식 도로 선형 신규 확보 0건, 통제 도형 신규 확보 0건입니다.</p><h2>공식 자료원과 확보 조건</h2><ul><li><a href="https://www.its.go.kr/nodelink/nodelinkStatus?service=inquiryNodelink">ITS 표준노드링크</a>: 도로망 후보. 거제 실제 파일·버전·좌표계·회전 제한을 확인해야 합니다.</li><li><a href="https://www.data.go.kr/data/15081955/fileData.do">국토교통부 전국도로터널정보표준데이터</a>: 2025-12-31 기준, 공공누리 제1유형. 공식 안내에도 필수 항목 누락으로 제외되는 시설이 있음을 명시합니다.</li><li><a href="https://www.data.go.kr/data/15059912/fileData.do">국토지리정보원 정밀도로지도</a>: 차로중심선·지하차도 등 후보. 공식 안내상 로그인·대용량 전송 SW가 필요합니다. 거제 제공 범위 미확인, 가입·설치 미실행.</li></ul><h2>민관협력 플랫폼 연계 시 필요한 항목</h2><ol>${result.nextAcquisition.map(item=>`<li>${escape(item)}</li>`).join('')}</ol><p>노드링크만으로 골목길·보행 통행 가능성이나 침수 시 경로 안전성을 보장하지 않습니다. 현재 도로망을 2024년 당시 도로망으로 간주하지 않습니다.</p><small>세부 HTTP 확인 결과·원자료 SHA-256은 road-investigation.json 참조. 위험판단·운영 도로망으로 자동 반영하지 않았습니다.</small></html>`);
console.log(JSON.stringify({out,sourceRows:rows.length,geojeUnderpasses:geoje.length,sourceMismatchCount:result.sourceMismatchCount,lengthConflictNames:result.lengthConflictNames,roadCentrelineFeaturesAcquired:0,sourceStatus:reachability.map(s=>({id:s.id,status:'httpStatus' in s?s.httpStatus:s.status}))}));
