// Read-only, offline diagnostic. Not imported by production routing or soak.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import * as shapefile from 'shapefile';
import proj4 from 'proj4';
import {passengerCarLink,type StandardLink,type StandardTurn} from '../src/validation/standardNodeLink';
import {traceDirectedTurnTopology} from '../src/validation/turnTopology';

const [rawArg,priorArg,outArg]=process.argv.slice(2);
if(!rawArg||!priorArg||!outArg)throw new Error('원본 roads, 이전 roads, 출력 폴더 필요');
const raw=resolve(rawArg),prior=resolve(priorArg),out=resolve(outArg);await mkdir(out,{recursive:true});
const json=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
const original=await json(join(prior,'road-semantics-audit.json'));
const turns:StandardTurn[]=original.pilot.connectorReview.filter((t:any)=>t.status==='unresolved');
if(turns.length!==4)throw new Error('원래 4건 목록이 변경됨');
const links:StandardLink[]=[];let scanned=0;
const source=await shapefile.openDbf(join(raw,'source-files/MOCT_LINK.dbf'),{encoding:'euc-kr'});
while(true){const r=await source.read();if(r.done)break;scanned++;const l=r.value as StandardLink;if(String(l.F_NODE).startsWith('387')||String(l.T_NODE).startsWith('387'))links.push(l);}
await writeFile(join(out,'geoje-node387-link-attributes.json'),JSON.stringify(links));
const byId=new Map(links.map(l=>[l.LINK_ID,l])),outgoing=new Map<string,StandardLink[]>(),incoming=new Map<string,StandardLink[]>();
for(const l of links){outgoing.set(l.F_NODE,[...(outgoing.get(l.F_NODE)??[]),l]);incoming.set(l.T_NODE,[...(incoming.get(l.T_NODE)??[]),l]);}
function shortest(t:StandardTurn,directed=true){
  if(directed)return traceDirectedTurnTopology(t,links);
  const a=byId.get(t.ST_LINK)!,b=byId.get(t.ED_LINK)!;
  if(!a||!b)throw new Error('참조 원본 링크 없음');
  const queue=[{node:a.T_NODE,distance:0,path:[] as string[]}],best=new Map([[a.T_NODE,0]]);let visited=0;
  while(queue.length){queue.sort((a,b)=>a.distance-b.distance);const s=queue.shift()!;if(s.distance!==best.get(s.node))continue;visited++;
    if(s.node===b.F_NODE)return {found:true,distanceM:s.distance,connectorIds:s.path,visited};
    for(const l of directed?(outgoing.get(s.node)??[]):[...(outgoing.get(s.node)??[]),...(incoming.get(s.node)??[])]){
      if([t.ST_LINK,t.ED_LINK].includes(l.LINK_ID)||passengerCarLink(l).status!=='allowed')continue;
      const n=l.F_NODE===s.node?l.T_NODE:l.F_NODE,d=s.distance+l.LENGTH;
      if(d>10000||!Number.isFinite(d)||d>=(best.get(n)??Infinity))continue;
      best.set(n,d);queue.push({node:n,distance:d,path:[...s.path,l.LINK_ID]});
    }
  }
  return {found:false,distanceM:null,connectorIds:[] as string[],visited};
}
const requiredNodes=new Set<string>(),requiredLinks=new Set<string>();
const details=turns.map(t=>{
  const start=byId.get(t.ST_LINK)!,end=byId.get(t.ED_LINK)!,directed=shortest(t),undirectedDiagnostic=shortest(t,false);
  const nearbyIds=new Set([start.T_NODE,end.F_NODE]);
  const adjacent=links.filter(l=>nearbyIds.has(l.F_NODE)||nearbyIds.has(l.T_NODE));
  for(const l of [start,end,...adjacent,...directed.connectorIds.map(id=>byId.get(id)!),...undirectedDiagnostic.connectorIds.map(id=>byId.get(id)!)]){requiredLinks.add(l.LINK_ID);requiredNodes.add(l.F_NODE);requiredNodes.add(l.T_NODE);}
  const path=directed.connectorIds.map(id=>byId.get(id)!);
  return {...t,startLink:start,endLink:end,directed,undirectedDiagnostic,
    connectorAttributes:path,entryAdjacency:adjacent.filter(l=>l.F_NODE===start.T_NODE||l.T_NODE===start.T_NODE),exitAdjacency:adjacent.filter(l=>l.F_NODE===end.F_NODE||l.T_NODE===end.F_NODE),
    classification:directed.found?'directed-detour-only-not-a-verified-turn':'no-directed-path-within-10km-selected-graph',
    automaticPromotion:false,navigationAuthorized:false,
    reason:'Full national DBF scanned; selection is any link with a 387-prefixed endpoint, NOT a claimed complete administrative or legal network. Shortest-path search has a 10km bound, excludes ST/ED edges and ignores intermediate turn restrictions for topology diagnosis only. Undirected results are deliberately invalid for navigation.'};
});
const wkt=await readFile(join(raw,'source-files/MOCT_LINK.prj'),'utf8'),geometries:any[]=[],nodes:any[]=[];
const project=(p:number[])=>proj4(wkt,'EPSG:4326',p);
const shp=await shapefile.open(join(raw,'source-files/MOCT_LINK.shp'),join(raw,'source-files/MOCT_LINK.dbf'),{encoding:'euc-kr'});
while(true){const r=await shp.read();if(r.done)break;const f=r.value as any;if(!requiredLinks.has(f.properties.LINK_ID))continue;const parts=f.geometry.type==='LineString'?[f.geometry.coordinates]:f.geometry.coordinates,converted=parts.map((p:number[][])=>p.map(project));geometries.push({...f,geometry:{...f.geometry,coordinates:f.geometry.type==='LineString'?converted[0]:converted}});}
const ns=await shapefile.open(join(raw,'source-files/MOCT_NODE.shp'),join(raw,'source-files/MOCT_NODE.dbf'),{encoding:'euc-kr'});
while(true){const r=await ns.read();if(r.done)break;const f=r.value as any;if(requiredNodes.has(f.properties.NODE_ID))nodes.push({...f,geometry:{...f.geometry,coordinates:project(f.geometry.coordinates)}});}
if(nodes.length!==requiredNodes.size||geometries.length!==requiredLinks.size)throw new Error('선별 선형·노드 누락');
const nm=new Map(nodes.map(f=>[f.properties.NODE_ID,f]));
for(const t of details){const a=nm.get(t.startLink.T_NODE)!,b=nm.get(t.endLink.F_NODE)!;const pa=proj4('EPSG:4326',wkt,a.geometry.coordinates),pb=proj4('EPSG:4326',wkt,b.geometry.coordinates);Object.assign(t,{entryNode:a,exitNode:b,straightGapM:Math.hypot(pa[0]-pb[0],pa[1]-pb[1])});}
const allTurns:any[]=[];const ts=await shapefile.openDbf(join(raw,'source-files/TURNINFO.dbf'),{encoding:'euc-kr'});
while(true){const r=await ts.read();if(r.done)break;const t=r.value as any;if(requiredNodes.has(t.NODE_ID))allTurns.push(t);}
const result={generatedAt:new Date().toISOString(),sourceZipSha256:original.sourceZipSha256,nationalAttributeRowsScanned:scanned,selectedLinks:links.length,details,referencedTurnRows:allTurns,
  policy:{productionChanged:false,soakChanged:false,actualTurnConfirmed:0,waterWork:false,coordinateOrPrefixMerging:false}};
for(const [name,data] of [['turn-trace.json',result],['turn-trace-links.geojson',{type:'FeatureCollection',features:geometries}],['turn-trace-nodes.geojson',{type:'FeatureCollection',features:nodes}]])await writeFile(join(out,name as string),JSON.stringify(data,null,2));
console.log(JSON.stringify({out,scanned,selectedLinks:links.length,details:details.map(t=>({node:t.NODE_ID,road:t.startLink.ROAD_NAME,type:t.TURN_TYPE,gapM:(t as any).straightGapM,directed:t.directed,undirected:t.undirectedDiagnostic})),productionChanged:false,soakChanged:false}));
