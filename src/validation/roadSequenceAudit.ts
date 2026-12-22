// Offline inspection of a supplied link sequence, not a path finder or a live
// closure rule. A static pass never authorizes navigation or facility access.
import {assertStandardGraph,auditStandardTurns,checkStandardMovement,passengerCarLink,type StandardLink,type StandardNode,type StandardTurn} from './standardNodeLink';

export function auditRoadSequence(ids:string[],links:StandardLink[],nodes:StandardNode[],turns:StandardTurn[]) {
  assertStandardGraph(links,nodes);
  const byId=new Map(links.map(l=>[l.LINK_ID,l])),byNode=new Map(nodes.map(n=>[n.NODE_ID,n]));
  const graphAudit=auditStandardTurns(links,nodes,turns);
  const heldNodes=new Set([...graphAudit.issues.map(i=>i.nodeId),...graphAudit.missingTurnNodes]);
  const path=ids.map(id=>byId.get(id));
  if(ids.length<1||new Set(ids).size!==ids.length||path.some(l=>!l))return {status:'invalid' as const,reason:'빈 경로·중복 링크·존재하지 않는 링크',transitions:[],linkChecks:[],navigationAuthorized:false as const};
  const linkChecks=path.map(l=>({linkId:l!.LINK_ID,...passengerCarLink(l!)}));
  const transitions=path.slice(1).map((next,index)=>{
    const previous=path[index]!,node=byNode.get(previous.T_NODE)!;
    let verdict=checkStandardMovement(previous,next!,node,turns);
    if(verdict.status==='allowed'&&heldNodes.has(node.NODE_ID))verdict={status:'review',reason:'해당 노드의 원본 회전 연결·상세 행 불완전: 중간 연결을 통과 허용으로 확정할 수 없음'};
    return {nodeId:node.NODE_ID,incomingId:previous.LINK_ID,outgoingId:next!.LINK_ID,...verdict};
  });
  const invalid=path.some((l,i)=>i>0&&path[i-1]!.T_NODE!==l!.F_NODE);
  const statuses=[...linkChecks,...transitions].map(r=>r.status);
  const status=invalid?'invalid':statuses.includes('blocked')?'blocked':statuses.includes('review')?'review':'static-pass';
  return {status:status as 'invalid'|'blocked'|'review'|'static-pass',reason:'현재 통제·보행 접근·침수 상태 및 분리 회전열의 의미는 별도 확인 필요',linkChecks,transitions,navigationAuthorized:false as const};
}
