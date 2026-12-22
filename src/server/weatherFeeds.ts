import { DiagnosticClient, ProviderFailure } from './providerDiagnostics';
import { parseKmaWeather, parseKmaForecast } from './weatherParser';
import {parseRadarGrid,radarProductTime,radarProductMissing} from './radarParser';

type Base={baseDate:string;baseTime:string};
type Point={lat:number;lng:number};
export class WeatherFeeds {
  constructor(private client:DiagnosticClient, private options:{
    weatherKey:()=>string; radarKey:()=>string; grid:(point:Point)=>{nx:number;ny:number};
    base:(cutoff:number)=>Base; clock?:()=>number; weatherTimeoutMs?:number; radarTimeoutMs?:number;
  }) {}
  async weather(point:Point) {
    const {nx,ny}=this.options.grid(point), nowBase=this.options.base(40), forecastBase={...this.options.base(45)};
    forecastBase.baseTime=forecastBase.baseTime.slice(0,2)+'30';
    const clock=this.options.clock??Date.now;
    const createUrl=(operation:string,base:Base,rows:number)=>{
      const url=new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/'+operation);
      for(const [name,value] of Object.entries({serviceKey:this.options.weatherKey(),pageNo:'1',numOfRows:String(rows),dataType:'JSON',base_date:base.baseDate,base_time:base.baseTime,nx:String(nx),ny:String(ny)}))url.searchParams.set(name,value);
      return url;
    };
    const envelope=(value:any,context:Parameters<Parameters<DiagnosticClient['read']>[5]>[1])=>{
      const code=value?.response?.header?.resultCode;
      if(code===undefined||code===null)context.fail('invalid_payload');
      if(/^\d{1,3}$/.test(String(code)))context.record.resultCode=String(code);
      if(String(code)!=='00')context.fail('api_result');
      if(!Array.isArray(value?.response?.body?.items?.item))context.fail('invalid_payload');
      // A successful response is not evidence that it belongs to this query.
      // Check every returned row, including non-rain categories, before assigning
      // the requested grid to the parsed result. Never relabel another grid.
      const coordinateMatches=(value:unknown,expected:number)=>
        (typeof value==='number'||typeof value==='string'&&/^\d+$/.test(value.trim()))&&
        Number.isSafeInteger(Number(value))&&Number(value)>0&&Number(value)===expected;
      if(value.response.body.items.item.some((row:any)=>!row||
        !coordinateMatches(row.nx,nx)||!coordinateMatches(row.ny,ny)))context.fail('invalid_payload');
    };
    const [observation,forecast]=await Promise.all([
      this.client.read('weather','observation',()=>createUrl('getUltraSrtNcst',nowBase,20),'json',this.options.weatherTimeoutMs??25000,(value,context)=>{
        envelope(value,context);parseKmaWeather(value,null,forecastBase,clock());return value;
      }),
      this.client.read('weather','forecast',()=>createUrl('getUltraSrtFcst',forecastBase,1000),'json',this.options.weatherTimeoutMs??25000,(value,context)=>{
        envelope(value,context);if(parseKmaForecast(value,forecastBase,clock()).expectedRainfall1h===null)context.partial('forecast_unavailable');return value;
      }).catch(error=>{if(error instanceof ProviderFailure)return {value:null,diagnostic:error.diagnostic};throw error;}),
    ]);
    return {...parseKmaWeather(observation.value,forecast.value,forecastBase,clock()),grid:{nx,ny},diagnostics:[observation.diagnostic,forecast.diagnostic]};
  }
  async radar(timeoutMs = this.options.radarTimeoutMs ?? 40000) {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 40000) throw new Error('레이더 요청 제한시간을 확인하세요.');
    const product=radarProductTime((this.options.clock??Date.now)());
    const result=await this.client.read('radar','radar_grid',()=>{
      const url=new URL('https://apihub.kma.go.kr/api/typ01/cgi-bin/url/nph-rdr_cmp1_api');
      for(const [name,value] of Object.entries({tm:product.tm,cmp:'PCPH',qcd:'MSK',obs:'ECHO',acc:'60',map:'HB',disp:'B',unit:'MM',authKey:this.options.radarKey()}))url.searchParams.set(name,value);
      return url;
    },'binary',Math.floor(timeoutMs),(bytes:Uint8Array,context)=>{
      const grid=parseRadarGrid(bytes),hasGrid=grid!==null;
      if(!hasGrid)context.partial(radarProductMissing(bytes)?'product_unavailable':'no_grid');
      return {source:'기상청 API허브 레이더 1시간 누적강수',connected:true,dataAvailable:hasGrid,
        message:hasGrid?'레이더 1시간 누적 격자자료 수신 완료 (위험점수 미반영)':'제공기관 연결은 확인했으나 요청 시각의 유효 격자자료가 없습니다.',
        ...(hasGrid?{observedAt:product.observedAt,unit:'mm',accumulationMinutes:60}:{}),
        receivedAt:new Date((this.options.clock??Date.now)()).toISOString(),bytes:bytes.length,
        ...(hasGrid?{width:grid.width,height:grid.height}:{width:null,height:null})};
    });
    return {...result.value,diagnostics:[result.diagnostic]};
  }
}
