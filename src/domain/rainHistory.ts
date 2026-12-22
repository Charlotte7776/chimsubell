// 11-29 관제 '현재 강수' → 최근 12시간 강수 막대. 서버 응답(/api/national/rain-history)과 가상 시연 값을 같은 모양으로 그린다.
// 결측(null)은 0으로 그리지 않는다('?' 표시).
export interface RainHistoryPoint{at:string;rain:number|null;stations:number}
export interface RainHistoryView{state:string;points:RainHistoryPoint[];message:string}
export interface RainBar{at:string;label:string;rain:number|null;height:number;band:'none'|'light'|'strong'|'very'|'extreme'}

const kstHour=(iso:string)=>new Date(Date.parse(iso)+9*3600_000).getUTCHours();
export function rainScaleMax(points:RainHistoryPoint[]){const max=Math.max(0,...points.map(p=>p.rain??0));return Math.max(40,Math.ceil(max/10)*10);}
export function rainBand(rain:number|null):RainBar['band']{if(rain===null||rain<=0)return 'none';if(rain>=50)return 'extreme';if(rain>=30)return 'very';if(rain>=15)return 'strong';return 'light';}
export function rainHistoryBars(points:RainHistoryPoint[]):RainBar[]{
 const max=rainScaleMax(points);
 return points.map(p=>({at:p.at,label:`${kstHour(p.at)}시`,rain:p.rain,height:p.rain===null?0:Math.max(p.rain>0?3:0,Math.round(100*p.rain/max)),band:rainBand(p.rain)}));
}
/** 가상 시연: 다음 1시간 예보(next)에서 시작해 차츰 약해지는 6시간. 실제 예보가 아님을 화면에 표시한다. */
export function syntheticForecast(next:number,now:number):RainHistoryPoint[]{
 const shape=[1,0.85,0.6,0.4,0.25,0.1];const start=Math.floor(now/3600_000)*3600_000+3600_000;
 return shape.map((f,i)=>({at:new Date(start+i*3600_000).toISOString(),rain:Math.round(next*f*10)/10,stations:1}));
}
/** 가상 시연: 지금 강수(current)까지 점점 강해지는 12시간. 실제 관측이 아님을 화면에 표시한다. */
export function syntheticRainHistory(current:number,now:number):RainHistoryView{
 const shape=[0,0,0.02,0.05,0.08,0.1,0.15,0.25,0.35,0.5,0.75,1];const end=Math.floor(now/3600_000)*3600_000;
 const points=shape.map((f,i)=>({at:new Date(end-(11-i)*3600_000).toISOString(),rain:Math.round(current*f*10)/10,stations:1}));
 return {state:'received',points,message:'가상 시나리오에서 만든 값입니다. 실제 관측이 아닙니다.'};
}
