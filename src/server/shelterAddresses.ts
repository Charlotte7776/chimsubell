// 11-23 대피시설 주소: 행정안전부 임시주거시설 원본(DSSP-IF-10945)이 주소 칸(RN_DTL_ADRES·DTL_ADRES)을 비워서 보낸다(운영 확인).
// 시설 좌표로 카카오 "좌표→주소" 변환을 해서 채운다. 원본 주소가 있으면 원본을 쓴다.
// - 결과는 시설 ID별로 저장(찾음 30일·못 찾음 1일). 응답을 오래 기다리지 않고, 늦은 조회는 다음 요청에 반영된다.
import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';

export type CoordToAddress=(lat:number,lng:number)=>Promise<{road?:string;lot?:string}|null>;
export const SHELTER_ADDRESS_POLICY={foundDays:30,missHours:24,waitMs:2500,maxPerCall:8} as const;
export const SHELTER_ADDRESS_SOURCE='카카오 좌표→주소(시설 좌표 기준)';
type Entry={at:string;address:string};
export class ShelterAddresses{
  private state:{version:1;items:Record<string,Entry>};private inflight=new Map<string,Promise<void>>();
  constructor(private path:string,private convert:CoordToAddress,private clock=Date.now){
    try{const s=JSON.parse(readFileSync(path,'utf8'));this.state=s?.version===1&&s.items?s:{version:1,items:{}};}catch{this.state={version:1,items:{}};}
  }
  private fresh(e:Entry|undefined){if(!e)return false;const age=this.clock()-Date.parse(e.at);return age<(e.address?SHELTER_ADDRESS_POLICY.foundDays*86400_000:SHELTER_ADDRESS_POLICY.missHours*3600_000);}
  private persist(){try{mkdirSync(dirname(this.path),{recursive:true});const tmp=this.path+'.tmp';writeFileSync(tmp,JSON.stringify(this.state),{mode:0o600});renameSync(tmp,this.path);}catch{console.warn('Shelter address cache could not be saved.');}}
  private lookup(s:{id:string;lat:number;lng:number}){
    const running=this.inflight.get(s.id);if(running)return running;
    const job=this.convert(s.lat,s.lng).then(hit=>{const address=String(hit?.road||hit?.lot||'').replace(/\s+/g,' ').trim().slice(0,120);
      this.state.items[s.id]={at:new Date(this.clock()).toISOString(),address};this.persist();})
      .catch(()=>{/* 실패는 저장하지 않고 다음 요청에 다시 시도 */}).finally(()=>this.inflight.delete(s.id));
    this.inflight.set(s.id,job);return job;
  }
  /** 원본 주소가 빈 시설에만 저장된 주소를 붙인다. 새로 찾을 것이 있으면 최대 waitMs 만 기다린다. */
  async attach<T extends {id:string;lat:number;lng:number;address:string}>(items:T[]):Promise<Array<T&{addressSource?:string}>>{
    const todo=items.filter(s=>!s.address.trim()&&!this.fresh(this.state.items[s.id])).slice(0,SHELTER_ADDRESS_POLICY.maxPerCall);
    if(todo.length)await Promise.race([Promise.all(todo.map(s=>this.lookup(s))),new Promise(r=>setTimeout(r,SHELTER_ADDRESS_POLICY.waitMs))]);
    return items.map(s=>{const e=this.state.items[s.id];return !s.address.trim()&&e?.address?{...s,address:e.address,addressSource:SHELTER_ADDRESS_SOURCE}:s;});
  }
}
