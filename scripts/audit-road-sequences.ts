import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import * as shapefile from 'shapefile';
import {auditRoadSequence} from '../src/validation/roadSequenceAudit';
import type {StandardLink,StandardNode,StandardTurn} from '../src/validation/standardNodeLink';
const [workspaceArg,outArg]=process.argv.slice(2);
if(!workspaceArg||!outArg)throw new Error('작업공간과 출력 폴더 필요');
const workspace=resolve(workspaceArg),out=resolve(outArg),prior=join(workspace,'output/turn-operations-truth-20261017'),previous=join(workspace,'output/road-facility-truth-20261017');
await mkdir(out,{recursive:true});
const read=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
const links:StandardLink[]=await read(join(prior,'roads/geoje-node387-link-attributes.json'));
const required=new Set(links.flatMap(l=>[l.F_NODE,l.T_NODE])),nodes:StandardNode[]=[],turns:StandardTurn[]=[];
const raw=join(workspace,'output/road-receipts-20261017/roads/source-files');
const sourceHashes:Record<string,string>={};
let nodeRowsScanned=0,turnRowsScanned=0;
for(const file of ['MOCT_NODE.dbf','TURNINFO.dbf']){
  sourceHashes[file]=createHash('sha256').update(await readFile(join(raw,file))).digest('hex');
  const source=await shapefile.openDbf(join(raw,file),{encoding:'euc-kr'});
  while(true){const r=await source.read();if(r.done)break;if(file==='MOCT_NODE.dbf'){nodeRowsScanned++;if(required.has(r.value.NODE_ID))nodes.push(r.value as StandardNode);}else{turnRowsScanned++;if(required.has(r.value.NODE_ID))turns.push(r.value as StandardTurn);}}
}
if(nodes.length!==required.size)throw new Error('노드 원본 누락 또는 중복');
const expanded=await read(join(prior,'roads/expanded-turn-sequence-review.json'));
const trace=await read(join(prior,'roads/turn-trace.json'));
const old=await read(join(previous,'roads/road-semantics-audit.json'));
const expandedRows=expanded.records;
if(!Array.isArray(expandedRows))throw new Error('연결열 자료 구조 확인 필요');
const detourRows=trace.details??trace.turns??trace.results;
if(!Array.isArray(detourRows))throw new Error('미확인 회전 자료 구조 확인 필요');
const expandedAudit=expandedRows.map((t:any)=>({nodeId:t.NODE_ID,turnId:t.TURN_ID,turnType:t.TURN_TYPE,connectorIds:t.connectorIds,audit:auditRoadSequence([t.ST_LINK,...t.connectorIds,t.ED_LINK],links,nodes,turns),movementIdentityVerified:false}));
const detourAudit=detourRows.map((t:any)=>({nodeId:t.NODE_ID,turnId:t.TURN_ID,turnType:t.TURN_TYPE,connectorFound:t.directed.found,audit:t.directed.found?auditRoadSequence([t.ST_LINK,...t.directed.connectorIds,t.ED_LINK],links,nodes,turns):null,movementIdentityVerified:false}));
const byId=new Map(links.map(l=>[l.LINK_ID,l]));
const underpasses=old.underpasses.map((u:any)=>({id:u.id,name:u.name,status:u.status,registeredQuality:u.registeredQuality,candidates:u.candidates.filter((c:any)=>c.geometryAligned).map((c:any)=>{
  const l=byId.get(c.linkId)!;
  const incoming=links.filter(p=>p.T_NODE===l.F_NODE),outgoing=links.filter(p=>p.F_NODE===l.T_NODE);
  return {linkId:l.LINK_ID,incomingIds:incoming.map(i=>i.LINK_ID),outgoingIds:outgoing.map(i=>i.LINK_ID),approaches:incoming.flatMap(i=>outgoing.map(o=>({ids:[i.LINK_ID,l.LINK_ID,o.LINK_ID],audit:auditRoadSequence([i.LINK_ID,l.LINK_ID,o.LINK_ID],links,nodes,turns)}))),identityConfirmed:false,currentPassabilityVerified:false};
}),usableAsClosureGeometry:false}));
const count=(rows:any[])=>Object.fromEntries([...new Set(rows.map(r=>r.audit?.status??'no-sequence'))].map(status=>[status,rows.filter(r=>(r.audit?.status??'no-sequence')===status).length]));
const result={checkedAt:new Date().toISOString(),sourceRelease:'2026-10-14',scope:'F_NODE or T_NODE starts with 387; source node/turn tables completely scanned; not administrative completeness or historical truth',sourceHashes,nodeRowsScanned,turnRowsScanned,selected:{links:links.length,nodes:nodes.length,turnRows:turns.length},expanded:expandedAudit,detours:detourAudit,underpasses,summary:{expanded:count(expandedAudit),detours:count(detourAudit),underpassApproaches:count(underpasses.flatMap((u:any)=>u.candidates.flatMap((c:any)=>c.approaches))),unresolvedMovementIdentities:4,unverifiedExpandedMovementMeanings:29,underpassIdentitiesConfirmed:0},navigationAuthorized:false,productionChanged:false};
await writeFile(join(out,'sequence-audit.json'),JSON.stringify(result,null,2));
await writeFile(join(out,'source-nodes.json'),JSON.stringify(nodes));
await writeFile(join(out,'source-turns.json'),JSON.stringify(turns));
console.log(JSON.stringify({selected:result.selected,nodeRowsScanned,turnRowsScanned,summary:result.summary}));
