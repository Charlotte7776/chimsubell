import type { LiveSnapshot, LiveSource, LiveSourceUpdate, LiveSourceValues, LiveUpdate, UserLocation } from '../types';
import { applyLiveUpdate, emptySnapshot, LIVE_SOURCES } from '../domain/liveReception';
import { LiveSourceDeadline } from './providerDiagnostics';

type Coordinates = Pick<UserLocation, 'lat' | 'lng'>;
export type SourceReaders = { [K in LiveSource]: (coords: Coordinates) => Promise<LiveSourceValues[K]> };
type Listener = (event: LiveUpdate) => void;
interface Job { events: LiveUpdate[]; listeners: Set<Listener>; completion: Promise<LiveSnapshot>; expires: number; }
export const LIVE_SOURCE_TIMEOUT_MS:Record<LiveSource,number>={location:30000,weather:30000,river:35000,radar:45000,shelters:140000,traffic:25000};

// One provider fan-out shared by streaming and legacy callers. Replay partial results
// to later subscribers without polling a provider again or leaking another location.
export class LiveHub {
  private jobs = new Map<string, Job>();
  constructor(private readers: SourceReaders, private failure: (error: unknown) => { ok: false; message: string },
    private clock = Date.now, private ttlMs = 120_000, private maxJobs = 500, private timeouts=LIVE_SOURCE_TIMEOUT_MS) {}
  private async read(source:LiveSource,coords:Coordinates) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new LiveSourceDeadline(source,this.timeouts[source])),this.timeouts[source]);});
    try{return await Promise.race([Promise.resolve().then(async():Promise<LiveSourceValues[LiveSource]>=>await this.readers[source](coords)),timeout]);}
    finally{clearTimeout(timer);}
  }
  async readSources(coords:Coordinates,required:readonly LiveSource[]):Promise<LiveSnapshot> {
    if(!required.length||required.some(source=>!LIVE_SOURCES.includes(source)))throw new Error('필요한 기관 목록 확인 실패');
    let snapshot=emptySnapshot({...coords,address:'조회 위치 · 주소 확인 중'}),finished=false;
    const received=new Set<LiveSource>();let subscription:ReturnType<LiveHub['subscribe']>|undefined;
    const result=new Promise<LiveSnapshot>((resolve,reject)=>{
      subscription=this.subscribe(coords,event=>{
        if(event.type!=='source'||finished)return;
        snapshot=applyLiveUpdate(snapshot,event);received.add(event.source);
        if(required.every(source=>received.has(source))){finished=true;resolve(snapshot);subscription?.unsubscribe();}
      });
      if(finished)subscription.unsubscribe();
      void subscription.completion.catch(error=>{if(!finished){finished=true;reject(error);}});
    });
    return result.finally(()=>subscription?.unsubscribe());
  }
  subscribe(coords: Coordinates, listener: Listener) {
    const now = this.clock(), key = `${coords.lat}:${coords.lng}`;
    for (const [name, value] of this.jobs) if (value.expires <= now) this.jobs.delete(name);
    let job = this.jobs.get(key);
    if (!job) {
      if (this.jobs.size >= this.maxJobs) {
        const completed = [...this.jobs].find(([, value]) => Number.isFinite(value.expires));
        if (completed) this.jobs.delete(completed[0]);
        else throw new Error('시연 서버가 사용 중입니다. 잠시 뒤 다시 조회하세요.');
      }
      job = { events: [{ type: 'start', location: { ...coords }, at: new Date(now).toISOString() }], listeners: new Set(), expires: Infinity, completion: undefined! };
      this.jobs.set(key, job);
      const current = job;
      const publish = (event: LiveUpdate) => {
        current.events.push(event);
        for (const receive of current.listeners) { try { receive(event); } catch { current.listeners.delete(receive); } }
      };
      current.completion = Promise.resolve().then(async () => {
        let snapshot = emptySnapshot({ ...coords, address: '조회 위치 · 주소 확인 중' });
        await Promise.all(LIVE_SOURCES.map(async source => {
          let data: LiveSourceValues[LiveSource];
          try { data = await this.read(source,coords); }
          catch (error) { data = source === 'location' ? { ...coords, address: '주소 확인 불가' } : this.failure(error); }
          const event = { type: 'source', source, data, at: new Date(this.clock()).toISOString() } as LiveSourceUpdate;
          snapshot = applyLiveUpdate(snapshot, event);
          publish(event); // Do not wait for the slowest institution.
        }));
        current.expires = this.clock() + this.ttlMs;
        publish({ type: 'complete', at: snapshot.updatedAt });
        current.listeners.clear();
        return snapshot;
      }).catch(error => {
        current.listeners.clear();
        if(this.jobs.get(key)===current)this.jobs.delete(key);
        throw error;
      });
    }
    for (const event of job.events) listener(event);
    if (!Number.isFinite(job.expires)) job.listeners.add(listener);
    const selected = job;
    return { completion: job.completion, unsubscribe: () => selected.listeners.delete(listener) };
  }
}
