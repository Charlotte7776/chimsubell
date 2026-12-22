// Offline vehicle-road audit only. This module is deliberately not imported by
// the live routing engine, provider clients or the operating soak collector.
export const ITS_TURN_TYPES = { '001':'비보호회전','002':'버스만회전','003':'회전금지','011':'U-TURN','012':'P-TURN','101':'좌회전금지','102':'직진금지','103':'우회전금지' } as const;
export interface StandardLink {LINK_ID:string;F_NODE:string;T_NODE:string;ROAD_USE:string;ROAD_TYPE:string;REST_VEH:string;LENGTH:number;[key:string]:unknown}
export interface StandardNode {NODE_ID:string;TURN_P:string;[key:string]:unknown}
export interface StandardTurn {NODE_ID:string;TURN_ID:number;ST_LINK:string;ED_LINK:string;TURN_TYPE:string;TURN_OPER:string;[key:string]:unknown}
export type MovementVerdict={status:'allowed'|'blocked'|'review';reason:string};
const id=(value:unknown)=>typeof value==='string'&&/^\d{10}$/.test(value);
export function assertStandardGraph(links:StandardLink[],nodes:StandardNode[]) {
  const nodeIds=new Set<string>(),linkIds=new Set<string>();
  for(const node of nodes){if(!id(node.NODE_ID)||nodeIds.has(node.NODE_ID)||!['0','1'].includes(node.TURN_P))throw new Error('노드 ID·회전제한 표시 오류');nodeIds.add(node.NODE_ID);}
  for(const link of links){
    if(!id(link.LINK_ID)||linkIds.has(link.LINK_ID)||!nodeIds.has(link.F_NODE)||!nodeIds.has(link.T_NODE)||link.F_NODE===link.T_NODE||!Number.isFinite(link.LENGTH)||link.LENGTH<=0)throw new Error('링크 ID·방향·길이·노드 참조 오류');
    linkIds.add(link.LINK_ID);
  }
}
export function passengerCarLink(link:StandardLink):MovementVerdict {
  if(link.ROAD_USE==='1')return {status:'blocked',reason:'원본 기준 미사용 도로'};
  if(link.ROAD_USE!=='0')return {status:'review',reason:'도로사용 코드 미확인'};
  if(link.REST_VEH==='0')return {status:'allowed',reason:'원본 기준 승용차 제한 없음; 현재 통제 상태는 별도'};
  // The standard permits up to five vehicle-restriction digits. An unknown
  // category or mixed "0" must not be silently treated as unrestricted.
  if(!/^[1-6]{1,5}$/.test(link.REST_VEH)||new Set(link.REST_VEH).size!==link.REST_VEH.length||link.REST_VEH.includes('6'))return {status:'review',reason:'차종 제한 코드 추가 확인 필요'};
  return link.REST_VEH.includes('1')?{status:'blocked',reason:'승용차 통행 제한'}:{status:'allowed',reason:'원본의 명시된 제한 차종에 승용차 없음'};
}
export function checkStandardMovement(incoming:StandardLink,outgoing:StandardLink,node:StandardNode,turns:StandardTurn[]):MovementVerdict {
  if(incoming.T_NODE!==node.NODE_ID||outgoing.F_NODE!==node.NODE_ID)return {status:'blocked',reason:'차량흐름 F_NODE → T_NODE 연결 불일치'};
  const approach=passengerCarLink(incoming);if(approach.status!=='allowed')return approach;
  const link=passengerCarLink(outgoing);if(link.status!=='allowed')return link;
  const atNode=turns.filter(turn=>turn.NODE_ID===node.NODE_ID);
  if(atNode.some(turn=>!Number.isSafeInteger(turn.TURN_ID)||turn.TURN_ID<1)||new Set(atNode.map(turn=>turn.TURN_ID)).size!==atNode.length)return {status:'review',reason:'회전 상세 식별자 오류 또는 중복'};
  if(!['0','1'].includes(node.TURN_P))return {status:'review',reason:'노드 회전제한 표시 미확인'};
  if(node.TURN_P==='0'&&atNode.length)return {status:'review',reason:'회전제한 없음 표시와 상세 행 충돌'};
  if(node.TURN_P==='1'&&!atNode.length)return {status:'review',reason:'회전제한 상세 행 누락'};
  if(atNode.some(turn=>!Object.hasOwn(ITS_TURN_TYPES,turn.TURN_TYPE)||!['0','1'].includes(turn.TURN_OPER)))return {status:'review',reason:'회전 코드 미확인'};
  const applicable=atNode.filter(turn=>turn.ST_LINK===incoming.LINK_ID&&turn.ED_LINK===outgoing.LINK_ID);
  if(applicable.some(turn=>turn.TURN_OPER==='0'&&['002','003','101','102','103'].includes(turn.TURN_TYPE)))return {status:'blocked',reason:'전일제 회전 또는 승용차 제한'};
  if(applicable.some(turn=>turn.TURN_OPER==='1'))return {status:'review',reason:'시간제 제한의 적용 시간표 미확인'};
  if(applicable.some(turn=>['011','012','001'].includes(turn.TURN_TYPE)))return {status:'review',reason:'유턴·P턴·비보호회전은 금지 코드가 아님; 자동 안내 전 별도 검토'};
  return {status:'allowed',reason:'제공된 상세 행 범위에서 해당 방향의 회전금지 없음; 실제 통행 안전 인증 아님'};
}
export function auditStandardTurns(links:StandardLink[],nodes:StandardNode[],turns:StandardTurn[]) {
  assertStandardGraph(links,nodes);
  const linkMap=new Map(links.map(link=>[link.LINK_ID,link])),nodeMap=new Map(nodes.map(node=>[node.NODE_ID,node]));
  const keys=new Set<string>(),issues:Array<{nodeId:string;turnId:number;reason:string}>=[];
  for(const turn of turns){
    const reasons:string[]=[],key=turn.NODE_ID+':'+turn.TURN_ID;
    if(keys.has(key))reasons.push('duplicate_turn_identity');keys.add(key);
    const node=nodeMap.get(turn.NODE_ID),from=linkMap.get(turn.ST_LINK),to=linkMap.get(turn.ED_LINK);
    if(!node)reasons.push('node_outside_selected_scope');else if(node.TURN_P!=='1')reasons.push('turn_p_conflict');
    if(!from||!to)reasons.push('referenced_link_outside_selected_scope');
    if(from&&from.T_NODE!==turn.NODE_ID)reasons.push('turn_entry_node_mismatch');
    if(to&&to.F_NODE!==turn.NODE_ID)reasons.push('separated_turn_exit_node_requires_review');
    if(!Object.hasOwn(ITS_TURN_TYPES,turn.TURN_TYPE)||!['0','1'].includes(turn.TURN_OPER))reasons.push('unrecognized_code');
    if(!Number.isSafeInteger(turn.TURN_ID)||turn.TURN_ID<1)reasons.push('invalid_turn_id');
    for(const reason of reasons)issues.push({nodeId:turn.NODE_ID,turnId:turn.TURN_ID,reason});
  }
  const missingTurnNodes=nodes.filter(node=>node.TURN_P==='1'&&!turns.some(turn=>turn.NODE_ID===node.NODE_ID)).map(node=>node.NODE_ID);
  return {issues,missingTurnNodes};
}
export function traceTurnConnectors(turn:StandardTurn,links:StandardLink[],maxDistanceM=150,maxHops=6) {
  const byId=new Map(links.map(link=>[link.LINK_ID,link])),from=byId.get(turn.ST_LINK),to=byId.get(turn.ED_LINK);
  if(!from||!to||from.T_NODE!==turn.NODE_ID)return {status:'unresolved' as const,connectorIds:[] as string[],reason:'진입 링크 방향 또는 대상 링크 미확인'};
  if(from.T_NODE===to.F_NODE)return {status:'direct' as const,connectorIds:[] as string[],distanceM:0};
  // Only follow actual directed source edges. Never join nearby coordinates or
  // merge IDs sharing a prefix: expanded IDs can belong to different junctions.
  const queue=[{node:from.T_NODE,path:[] as string[],distance:0,seen:new Set([from.T_NODE])}];
  while(queue.length){
    queue.sort((a,b)=>a.distance-b.distance);const current=queue.shift()!;
    if(current.node===to.F_NODE)return {status:'expanded-candidate' as const,connectorIds:current.path,distanceM:current.distance,reason:'원본 연결 도로 확인. 이 경로에 대한 회전제한 적용 의미는 추가 검토 필요'};
    if(current.path.length>=maxHops)continue;
    for(const next of links){
      if(next.F_NODE!==current.node||[turn.ST_LINK,turn.ED_LINK].includes(next.LINK_ID)||current.seen.has(next.T_NODE)||passengerCarLink(next).status!=='allowed'||current.distance+next.LENGTH>maxDistanceM)continue;
      queue.push({node:next.T_NODE,path:[...current.path,next.LINK_ID],distance:current.distance+next.LENGTH,seen:new Set([...current.seen,next.T_NODE])});
    }
  }
  return {status:'unresolved' as const,connectorIds:[] as string[],reason:'제공 선형과 보수적 탐색 한도 내 연결 미확인. 실제 단절로 단정하지 않음'};
}
// Dijkstra state includes the incoming link. A node-only state loses the
// history required to enforce turn restrictions after approaching a junction.
export function auditedVehiclePath(links:StandardLink[],nodes:StandardNode[],turns:StandardTurn[],origin:string,destination:string) {
  assertStandardGraph(links,nodes);
  const nodeMap=new Map(nodes.map(node=>[node.NODE_ID,node]));
  if(!nodeMap.has(origin)||!nodeMap.has(destination)||origin===destination)return null;
  const findings=auditStandardTurns(links,nodes,turns),badNodes=new Set(findings.issues.map(issue=>issue.nodeId));
  const outgoing=new Map<string,StandardLink[]>();for(const link of links)outgoing.set(link.F_NODE,[...(outgoing.get(link.F_NODE)??[]),link]);
  const states=new Map<string,{node:string;incoming?:StandardLink;cost:number;path:string[]}>();states.set('start',{node:origin,cost:0,path:[]});const visited=new Set<string>();
  while(true){
    let best:string|undefined,cost=Infinity;for(const [key,state]of states)if(!visited.has(key)&&state.cost<cost){best=key;cost=state.cost;}
    if(best===undefined)return null;visited.add(best);const current=states.get(best)!;
    if(current.node===destination)return {roadIds:current.path,distanceM:current.cost,meaning:'Offline static vehicle-graph candidate only; not live guidance or pedestrian access'};
    for(const next of outgoing.get(current.node)??[]){
      if(passengerCarLink(next).status!=='allowed'||current.incoming&&(badNodes.has(current.node)||checkStandardMovement(current.incoming,next,nodeMap.get(current.node)!,turns).status!=='allowed'))continue;
      const key=next.LINK_ID,nextCost=current.cost+next.LENGTH;
      if(nextCost<(states.get(key)?.cost??Infinity))states.set(key,{node:next.T_NODE,incoming:next,cost:nextCost,path:[...current.path,next.LINK_ID]});
    }
  }
}
