export function nationalDisplayState(state:string,at:string|undefined,ttlMs:number,now=Date.now()){
 if(!['received','partial','empty','stale'].includes(state))return state;
 const time=Date.parse(at||'');return !Number.isFinite(time)||time>now+300000||now-time>ttlMs?'stale':state;
}
