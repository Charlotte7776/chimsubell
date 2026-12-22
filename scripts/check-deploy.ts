import dotenv from 'dotenv';
import { readFile,readdir } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const app=resolve(dirname(fileURLToPath(import.meta.url)),'..');
for(const file of ['.env','../../.env','../../.env.kakao'])dotenv.config({path:resolve(app,file),quiet:true});
const names=['KMA_SERVICE_KEY','HRFCO_SERVICE_KEY','SAFETYDATA_SERVICE_KEY','KAKAO_REST_API_KEY','UTIC_SERVICE_KEY'];
const secretNames=[...names,'KMA_API_HUB_AUTH_KEY'];
const checks:{name:string;ok:boolean;detail?:string}[]=names.map(name=>({name,ok:!!process.env[name]?.trim()}));
const files:string[]=[];
async function walk(dir:string){for(const item of await readdir(dir,{withFileTypes:true})){const path=resolve(dir,item.name);if(item.isDirectory())await walk(path);else files.push(path);}}
try{await walk(resolve(app,'dist'));checks.push({name:'production_build',ok:true});}catch{checks.push({name:'production_build',ok:false});}
let leaked=false;
for(const path of files){const text=await readFile(path,'utf8');if(secretNames.some(name=>process.env[name]&&text.includes(process.env[name]!)))leaked=true;}
checks.push({name:'private_keys_absent_from_frontend',ok:!leaked});
checks.push({name:'https_origin',ok:/^https:\/\/[^/]+$/.test(process.env.PUBLIC_ORIGIN??''),detail:'실제 배포 전 PUBLIC_ORIGIN 설정'});
checks.push({name:'public_map_key',ok:!!process.env.VITE_KAKAO_MAP_KEY,detail:'JavaScript 지도키는 공개용. 실제 SDK 도메인 등록은 별도 확인'});
if(process.argv.includes('--local')){
  const response=await fetch('http://localhost:3000/api/health',{signal:AbortSignal.timeout(5000)}).catch(()=>null);
  checks.push({name:'local_health',ok:response?.ok??false});
}
console.log(JSON.stringify({checks,manualRequired:['플랫폼 자원 승인 및 지원 종료/요금 조건 확인','UTIC 서버 송신 IP 허용 확인','카카오 JavaScript SDK 실제 HTTPS 도메인 등록','실제 모바일 GPS 권한 및 재시작/장애 시 안내 보류 점검','Docker 호스트 빌드·컨테이너 테스트'],secretValuesPrinted:false},null,2));
if(checks.some(c=>!c.ok&&c.name!=='https_origin'))process.exitCode=1;
