// 11-11 재난문자 해석 정확도 측정. 서버(운영 컨테이너)에서 묶음 파일로 실행해 결과 JSON 을 표준출력으로 낸다.
// 입력: 환경변수 EVAL_SMS 에 base64 JSON [{id,text}]. 지오코딩은 하지 않는다(추출만 측정).
import {extractAlertPlaces,ALERT_PLACE_PATTERN} from '../src/server/alertPlaces';
const items:Array<{id:string;text:string}>=JSON.parse(Buffer.from(process.env.EVAL_SMS??'','base64').toString('utf8'));
const out:Array<{id:string;skipped:boolean;places:unknown;ms:number;error?:string}>=[];
for(const item of items){
  const skipped=!ALERT_PLACE_PATTERN.test(item.text);const t0=Date.now();
  if(skipped){out.push({id:item.id,skipped,places:[],ms:0});continue;}
  try{out.push({id:item.id,skipped,places:await extractAlertPlaces(item.text),ms:Date.now()-t0});}
  catch(e){out.push({id:item.id,skipped,places:[],ms:Date.now()-t0,error:(e as Error).constructor.name});}
}
console.log('EVAL_RESULT '+JSON.stringify(out));
