import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as shapefile from 'shapefile';
import proj4 from 'proj4';
import {auditStandardTurns,checkStandardMovement,passengerCarLink,ITS_TURN_TYPES,traceTurnConnectors} from '../src/validation/standardNodeLink';

if(!process.argv[2]||!process.argv[3])throw new Error('이전 도로 조사 폴더와 새 출력 폴더를 명시하세요.');
const previous=resolve(process.argv[2]),out=resolve(process.argv[3]),input=join(previous,'source-files');await mkdir(out,{recursive:true});
const json=async(path:string)=>JSON.parse(await readFile(path,'utf8'));
const metadata=await json(join(previous,'road-geometry-acquisition.json')),pilot=await json(join(previous,'geoje-pilot-links.geojson'));
const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),inventory=await json(join(app,'public/data/underpass-inventory.v1.json'));
const wkt=await readFile(join(input,'MOCT_LINK.prj'),'utf8');if(wkt.trim()!==metadata.sourceCrsWkt)throw new Error('이전 조사와 다른 좌표계');
const project=(point:number[])=>proj4('EPSG:4326',wkt,point),unproject=(point:number[])=>proj4(wkt,'EPSG:4326',point);
const endpoints=inventory.items.flatMap((item:any)=>[item.start,item.end].map(p=>project([p.lng,p.lat])));
const combined=new Map<string,any>(pilot.features.map((feature:any)=>[feature.properties.LINK_ID,feature]));
const source=await shapefile.open(join(input,'MOCT_LINK.shp'),join(input,'MOCT_LINK.dbf'),{encoding:'euc-kr'});let scanned=0;
while(true){
  const row=await source.read();if(row.done)break;scanned++;const f=row.value as any;
  if(!f.geometry||combined.has(f.properties.LINK_ID))continue;
  if(!['LineString','MultiLineString'].includes(f.geometry.type))throw new Error('링크 형상 오류');
  const parts:number[][][]=f.geometry.type==='LineString'?[f.geometry.coordinates]:f.geometry.coordinates;
  const points=parts.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  // Analysis neighborhoods only, not a claimed administrative or safety boundary.
  if(!endpoints.some(p=>p[0]+500>=bounds[0]&&p[0]-500<=bounds[2]&&p[1]+500>=bounds[1]&&p[1]-500<=bounds[3]))continue;
  const converted=parts.map(line=>line.map(unproject));combined.set(f.properties.LINK_ID,{...f,geometry:{...f.geometry,coordinates:f.geometry.type==='LineString'?converted[0]:converted}});
}
const required=new Set<string>([...combined.values()].flatMap(f=>[f.properties.F_NODE,f.properties.T_NODE])),nodes:any[]=[];
const ns=await shapefile.open(join(input,'MOCT_NODE.shp'),join(input,'MOCT_NODE.dbf'),{encoding:'euc-kr'});
while(true){const row=await ns.read();if(row.done)break;const f=row.value as any;if(required.has(f.properties.NODE_ID))nodes.push({...f,geometry:{...f.geometry,coordinates:unproject(f.geometry.coordinates)}});}
if(new Set(nodes.map(f=>f.properties.NODE_ID)).size!==required.size)throw new Error('근방 도로의 필수 노드 누락·중복');
const pilotIds=new Set<string>(pilot.features.flatMap((f:any)=>[f.properties.F_NODE,f.properties.T_NODE])),allTurns:any[]=[],pilotTurns:any[]=[];
const ts=await shapefile.openDbf(join(input,'TURNINFO.dbf'),{encoding:'euc-kr'});
while(true){const row=await ts.read();if(row.done)break;const turn=row.value as any;if(required.has(turn.NODE_ID))allTurns.push(turn);if(pilotIds.has(turn.NODE_ID))pilotTurns.push(turn);}
const links=pilot.features.map((f:any)=>f.properties),pilotNodes=nodes.filter(f=>pilotIds.has(f.properties.NODE_ID)),audit=auditStandardTurns(links,pilotNodes.map(f=>f.properties),pilotTurns);
const connectorReview=pilotTurns.map(turn=>({...turn,...traceTurnConnectors(turn,links)})),heldNodes=new Set(audit.issues.map(issue=>issue.nodeId));
const count=(rows:any[],key:string)=>Object.fromEntries([...new Set(rows.map(r=>String(r[key])))].map(value=>[value,rows.filter(r=>String(r[key])===value).length]));
const movements:any[]=[];
for(const node of pilotNodes){
  const incoming=links.filter((link:any)=>link.T_NODE===node.properties.NODE_ID),outgoing=links.filter((link:any)=>link.F_NODE===node.properties.NODE_ID);
  for(const from of incoming)for(const to of outgoing){let decision=checkStandardMovement(from,to,node.properties,pilotTurns);if(heldNodes.has(node.properties.NODE_ID)&&decision.status==='allowed')decision={status:'review',reason:'분리된 진출 노드의 회전제한 적용을 추가 검토해야 함'};movements.push({nodeId:node.properties.NODE_ID,from:from.LINK_ID,to:to.LINK_ID,...decision});}
}
const underpassLinks=[...combined.values()].filter(f=>f.properties.ROAD_TYPE==='002');
const distance=(a:number[],b:number[])=>{const x=project(a),y=project(b);return Math.hypot(x[0]-y[0],x[1]-y[1]);};
const nodeMap=new Map(nodes.map(f=>[f.properties.NODE_ID,f]));
const matching=inventory.items.map((item:any)=>{
  const a=[item.start.lng,item.start.lat],b=[item.end.lng,item.end.lat];
  const candidates=underpassLinks.map(f=>{
    const parts=f.geometry.type==='LineString'?[f.geometry.coordinates]:f.geometry.coordinates,start=parts[0][0],end=parts.at(-1)!.at(-1)!;
    const forward=[distance(a,start),distance(b,end)],reverse=[distance(a,end),distance(b,start)],gaps=forward[0]+forward[1]<=reverse[0]+reverse[1]?forward:reverse;
    const p=f.properties,fn=nodeMap.get(p.F_NODE),tn=nodeMap.get(p.T_NODE);
    return {linkId:p.LINK_ID,roadName:p.ROAD_NAME,roadType:p.ROAD_TYPE,sourceLengthM:p.LENGTH,registeredLengthM:item.registeredLengthM,
      endpointGapsM:gaps.map(v=>Math.round(v*10)/10),geometryAligned:gaps.every(v=>v<=30),registeredLengthConflict:item.quality==='length-conflict',
      fromNode:fn.properties,toNode:tn.properties,
      incomingIds:[...combined.values()].filter(n=>n.properties.T_NODE===p.F_NODE).map(n=>n.properties.LINK_ID),
      outgoingIds:[...combined.values()].filter(n=>n.properties.F_NODE===p.T_NODE).map(n=>n.properties.LINK_ID),
      identityConfirmed:false,entranceSurveyed:false};
  }).sort((a,b)=>Math.max(...a.endpointGapsM)-Math.max(...b.endpointGapsM)).slice(0,3);
  return {id:item.id,name:item.name,registeredQuality:item.quality,candidates,
    status:candidates.some(c=>c.geometryAligned)?'official-underpass-geometry-candidate':'not-linked-no-aligned-official-underpass-geometry',
    reason:'도로유형 002와 양 끝 노드의 30m 이내 대조는 조사 후보만 뜻함. 시설 ID 대조·진입부 실측·기관 확인 전 확정 연결 금지'};
});
const sourceManifest={hwpUrl:'https://www.its.go.kr/file/creteriaForITS/roadConstrtStandard.hwp',effectiveDate:'2026-07-01',notice:'국토교통부고시 제2026-344호',
  hwpSha256:'cb3dc0d73fe83092a61bc9692e92c3c0c54ddb861bd8615a0bcfa07442912934',codeTableImages:['BIN0019.gif','BIN001B.gif','BIN0023.gif'],
  clauses:['5.2.6 회전정보','5.3.4 나·다 차량흐름의 시·종점','5.3.4 머 코드표'],turnCodes:ITS_TURN_TYPES,roadUse:{'0':'사용','1':'미사용'},roadTypes:{'000':'일반도로','001':'고가차도','002':'지하차도','003':'교량','004':'터널'}};
const result={checkedAt:new Date().toISOString(),sourceManifest,sourceZipSha256:metadata.zipSha256,scannedSourceLinks:scanned,
  pilot:{links:links.length,nodes:pilotNodes.length,turnRows:pilotTurns.length,turnFlags:count(pilotNodes.map(f=>f.properties),'TURN_P'),turnTypes:count(pilotTurns,'TURN_TYPE'),turnOperating:count(pilotTurns,'TURN_OPER'),roadUse:count(links,'ROAD_USE'),vehicleEligibility:count(links.map((l:any)=>passengerCarLink(l)),'status'),audit,movementCounts:count(movements,'status'),connectorReview,connectorCounts:count(connectorReview,'status'),turnSelectionMeaning:'Complete TURNINFO scan filtered by NODE_ID in pilot nodes. Earlier any-link heuristic returned 40 rows including 4 rows at nodes outside this scope.'},
  neighborhood:{links:combined.size,nodes:nodes.length,officialUnderpassLinks:underpassLinks.length,turnRows:allTurns.length,meaning:'Pilot plus 500m endpoint-bbox neighborhoods, not a complete Geoje network'},underpasses:matching,
  policy:{productionChanged:false,soakChanged:false,riverEvidenceWork:false,automaticIdentityPromotion:false,routeCandidateIsSafe:false},
  unresolved:['Time-dependent turn schedules and unprotected/U-turn/P-turn navigation need additional operational rules','Underpass registered inventory has no verified matching official facility ID or surveyed entrance','No current flood/closure or pedestrian-access guarantee','Static release date is not historical first availability']};
for(const [name,value]of [['road-semantics-audit.json',result],['pilot-turns-complete.json',pilotTurns],['pilot-movements-audit.json',movements],['underpass-neighborhood-links.geojson',{type:'FeatureCollection',features:[...combined.values()]}],['underpass-neighborhood-nodes.geojson',{type:'FeatureCollection',features:nodes}]])await writeFile(join(out,name as string),JSON.stringify(value,null,2));
console.log(JSON.stringify({out,pilot:result.pilot,neighborhood:result.neighborhood,underpasses:matching.map((m:any)=>({name:m.name,status:m.status,aligned:m.candidates.filter((c:any)=>c.geometryAligned).map((c:any)=>({linkId:c.linkId,gaps:c.endpointGapsM,incoming:c.incomingIds.length,outgoing:c.outgoingIds.length}))}))}));
