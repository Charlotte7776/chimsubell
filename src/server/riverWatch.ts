// 11-11 하천 실시간 자동 접수: 홍수통제소 전국 10분 수위 + 기준수위(6시간 캐시) + 홍수특보 발령 목록을 10분마다 읽는다.
// 하루 호출 ≈ 10분 수위 144 + 특보 144 + 메타 4 (river 일일 한도 3000 안). 실패하면 이전 결과를 쓰지 않고 상태만 기록한다.
import {floodForecasts,gaugeReadings,type FloodForecast,type RiverGaugeReading} from '../domain/riverIntake';

type Reader=(url:URL)=>Promise<any>;
// 11-24 Codex 점검: 홍수특보 조회가 실패해도 수위만 받으면 전체가 'received'였다 → forecastState로 따로 기록.
export interface RiverWatchView{state:'received'|'unavailable'|'disabled';code?:string;fetchedAt:string;gauges:RiverGaugeReading[];forecasts:FloodForecast[];stations:number;observed:number;forecastState?:'received'|'unavailable'}
const rowsOf=(json:any)=>Array.isArray(json?.content)?json.content:(json?.code==='990'?[]:null);
export class RiverWatch{
 private meta:{until:number;rows:any[]}|null=null;private last:{until:number;value:RiverWatchView}|null=null;private pending:Promise<RiverWatchView>|null=null;
 constructor(private read:Reader,private key:()=>string|undefined,private clock=Date.now){}
 async readAll():Promise<RiverWatchView>{
  const now=this.clock();if(this.last&&this.last.until>now)return this.last.value;if(this.pending)return this.pending;
  this.pending=this.fetch().finally(()=>{this.pending=null;});const value=await this.pending;this.last={until:this.clock()+10*60_000,value};return value;
 }
 private async fetch():Promise<RiverWatchView>{
  const now=this.clock(),at=new Date(now).toISOString(),key=this.key();
  if(!key)return {state:'disabled',code:'NO_KEY',fetchedAt:at,gauges:[],forecasts:[],stations:0,observed:0};
  const url=(path:string)=>new URL(`https://api.hrfco.go.kr/${encodeURIComponent(key)}/${path}`);
  try{
   if(!this.meta||this.meta.until<now){const rows=rowsOf(await this.read(url('waterlevel/info.json')));if(!rows?.length)throw Error('RIVER_META');this.meta={until:now+6*3600_000,rows};}
   const [list,fct]=await Promise.all([this.read(url('waterlevel/list/10M.json')),this.read(url('fldfct/list.json')).catch(()=>null)]);
   const observations=rowsOf(list);if(!observations)throw Error('RIVER_LIST');
   const forecastParsed=rowsOf(fct),forecastRows=forecastParsed??[];
   return {state:'received',fetchedAt:at,gauges:gaugeReadings(this.meta.rows,observations,now),forecasts:floodForecasts(forecastRows),stations:this.meta.rows.length,observed:observations.length,forecastState:forecastParsed?'received':'unavailable'};
  }catch(e){
   // 키가 들어간 URL·응답 본문은 남기지 않는다.
   const code=e instanceof Error&&/^RIVER_/.test(e.message)?e.message:e instanceof Error&&e.message==='daily-cap'?'DAILY_CAP':'RIVER_FETCH';
   return {state:'unavailable',code,fetchedAt:at,gauges:[],forecasts:[],stations:this.meta?.rows.length??0,observed:0};
  }
 }
}
