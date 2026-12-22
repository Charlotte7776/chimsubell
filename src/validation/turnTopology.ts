// Offline topology diagnosis only: ignoring intermediate turn rules is explicit.
// Do not import this into navigation, risk scoring or a live provider client.
import {passengerCarLink,type StandardLink,type StandardTurn} from './standardNodeLink';

export function traceDirectedTurnTopology(turn:StandardTurn,links:StandardLink[],maxDistanceM=10000) {
  if(!Number.isFinite(maxDistanceM)||maxDistanceM<=0||maxDistanceM>10000)throw new Error('진단 탐색 범위는 0 초과 10km 이하');
  const byId=new Map<string,StandardLink>(),outgoing=new Map<string,StandardLink[]>();
  for(const l of links){
    if(!/^\d{10}$/.test(l.LINK_ID)||!/^\d{10}$/.test(l.F_NODE)||!/^\d{10}$/.test(l.T_NODE)||byId.has(l.LINK_ID)||l.F_NODE===l.T_NODE||!Number.isFinite(l.LENGTH)||l.LENGTH<=0)throw new Error('원본 링크 식별자·길이·방향 오류');
    byId.set(l.LINK_ID,l);outgoing.set(l.F_NODE,[...(outgoing.get(l.F_NODE)??[]),l]);
  }
  const start=byId.get(turn.ST_LINK),end=byId.get(turn.ED_LINK);
  if(!start||!end||start.T_NODE!==turn.NODE_ID)throw new Error('시작·종료 링크 또는 진입 노드 참조 오류');
  const best=new Map([[start.T_NODE,0]]),queue=[{node:start.T_NODE,distance:0,path:[] as string[]}];let visited=0;
  while(queue.length){
    queue.sort((a,b)=>a.distance-b.distance);const s=queue.shift()!;if(s.distance!==best.get(s.node))continue;visited++;
    if(s.node===end.F_NODE)return {found:true,distanceM:s.distance,connectorIds:s.path,visited,navigationAuthorized:false as const,intermediateTurnRulesApplied:false as const};
    for(const l of outgoing.get(s.node)??[]){
      if(l.LINK_ID===turn.ST_LINK||l.LINK_ID===turn.ED_LINK||passengerCarLink(l).status!=='allowed')continue;
      const distance=s.distance+l.LENGTH;if(distance>maxDistanceM||distance>=(best.get(l.T_NODE)??Infinity))continue;
      best.set(l.T_NODE,distance);queue.push({node:l.T_NODE,distance,path:[...s.path,l.LINK_ID]});
    }
  }
  return {found:false,distanceM:null,connectorIds:[] as string[],visited,navigationAuthorized:false as const,intermediateTurnRulesApplied:false as const};
}

// A shortest connector is only an unconfirmed interpretation of a TURNINFO
// start/end pair. Neither "found" nor a shared ID prefix authorizes the maneuver.
export function reviewExpandedTurnSequence(turn:StandardTurn,connectorIds:string[],links:StandardLink[]) {
  const byId=new Map(links.map(l=>[l.LINK_ID,l]));
  if(byId.size!==links.length)throw new Error('중복 링크');
  const ids=[turn.ST_LINK,...connectorIds,turn.ED_LINK],path=ids.map(id=>byId.get(id));
  if(new Set(ids).size!==ids.length||path.some(l=>!l)||path[0]!.T_NODE!==turn.NODE_ID||path.some((l,i)=>i>0&&path[i-1]!.T_NODE!==l!.F_NODE))return {status:'invalid' as const,reason:'실제 원본 방향으로 이어지지 않는 회전열',navigationAuthorized:false as const};
  if(path.some(l=>passengerCarLink(l!).status!=='allowed'))return {status:'invalid' as const,reason:'사용·차종 조건 미충족',navigationAuthorized:false as const};
  return {status:'review' as const,reason:connectorIds.length?'연결열은 있으나 회전 적용 구간·시간·표지 확인 전 자동 허용 또는 금지 해석을 확정하지 않음':'직접 연결도 회전 규정 확인은 별도',navigationAuthorized:false as const};
}
