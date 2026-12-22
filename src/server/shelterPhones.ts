// 11-12 대피시설 전화번호: 정부 임시주거시설 명단에는 전화번호가 없어 카카오 장소 정보에서 찾는다.
// - 시설 좌표 반경 300m 안, 이름이 맞는 장소의 전화번호만 쓴다. 애매하면 비워 두고 앱은 시·군·구청 찾기 버튼을 보여 준다.
// - 결과는 시설 ID별로 저장(찾음 7일·못 찾음 1일). 응답을 오래 기다리지 않고, 늦은 조회는 다음 요청에 반영된다.
import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {shelterKey} from './shelterOpenings';

export type PlaceHit={name:string;phone:string;distanceM?:number};
export type PlaceSearch=(query:string,near:{lat:number;lng:number;radius:number})=>Promise<PlaceHit[]>;
export const SHELTER_PHONE_POLICY={radiusM:300,foundDays:7,missHours:24,waitMs:2500,maxPerCall:8} as const;
const PHONE=/^0\d{1,2}-\d{3,4}-\d{4}$|^1\d{3}-\d{4}$/;
export function pickPhone(name:string,hits:ReadonlyArray<PlaceHit>):PlaceHit|null{
  const key=shelterKey(name);if(key.length<3)return null;
  const ok=hits.filter(h=>PHONE.test(h.phone.trim())&&(h.distanceM===undefined||h.distanceM<=SHELTER_PHONE_POLICY.radiusM))
    .filter(h=>{const k=shelterKey(h.name);return k===key||(k.length>=3&&(k.includes(key)||key.includes(k)));});
  const exact=ok.filter(h=>shelterKey(h.name)===key);if(exact.length)return exact[0];
  const phones=new Set(ok.map(h=>h.phone));return phones.size===1?ok[0]:null;// 서로 다른 번호면 고르지 않는다
}
type Entry={at:string;phone:string;place?:string};
export class ShelterPhones{
  private state:{version:1;items:Record<string,Entry>};private inflight=new Map<string,Promise<void>>();
  constructor(private path:string,private search:PlaceSearch,private clock=Date.now){
    try{const s=JSON.parse(readFileSync(path,'utf8'));this.state=s?.version===1&&s.items?s:{version:1,items:{}};}catch{this.state={version:1,items:{}};}
  }
  private fresh(e:Entry|undefined){if(!e)return false;const age=this.clock()-Date.parse(e.at);return age<(e.phone?SHELTER_PHONE_POLICY.foundDays*86400_000:SHELTER_PHONE_POLICY.missHours*3600_000);}
  private persist(){try{mkdirSync(dirname(this.path),{recursive:true});const tmp=this.path+'.tmp';writeFileSync(tmp,JSON.stringify(this.state),{mode:0o600});renameSync(tmp,this.path);}catch{console.warn('Shelter phone cache could not be saved.');}}
  private lookup(s:{id:string;name:string;lat:number;lng:number}){
    const running=this.inflight.get(s.id);if(running)return running;
    const job=this.search(s.name,{lat:s.lat,lng:s.lng,radius:SHELTER_PHONE_POLICY.radiusM}).then(hits=>{const hit=pickPhone(s.name,hits);
      this.state.items[s.id]={at:new Date(this.clock()).toISOString(),phone:hit?.phone.trim()??'',...(hit?{place:hit.name}:{})};this.persist();})
      .catch(()=>{/* 실패는 저장하지 않고 다음 요청에 다시 시도 */}).finally(()=>this.inflight.delete(s.id));
    this.inflight.set(s.id,job);return job;
  }
  /** 저장된 번호를 붙여 돌려준다. 새로 찾을 것이 있으면 최대 waitMs 만 기다린다. */
  async attach<T extends {id:string;name:string;lat:number;lng:number;phone:string}>(items:T[]):Promise<Array<T&{phoneSource?:string}>>{
    const todo=items.filter(s=>!this.fresh(this.state.items[s.id])).slice(0,SHELTER_PHONE_POLICY.maxPerCall);
    if(todo.length)await Promise.race([Promise.all(todo.map(s=>this.lookup(s))),new Promise(r=>setTimeout(r,SHELTER_PHONE_POLICY.waitMs))]);
    return items.map(s=>{const e=this.state.items[s.id];return !s.phone&&e?.phone?{...s,phone:e.phone,phoneSource:'카카오 장소 정보'}:s;});
  }
}
