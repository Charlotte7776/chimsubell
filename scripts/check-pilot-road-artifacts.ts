import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import booleanIntersects from '@turf/boolean-intersects';
import proj4 from 'proj4';

if(!process.argv[2])throw new Error('검사할 조사 산출물 폴더를 명시하세요.');
const folder=resolve(process.argv[2]);
const read=async(name:string)=>JSON.parse(await readFile(join(folder,name),'utf8'));
const metadata=await read('road-geometry-acquisition.json'),links=await read('geoje-pilot-links.geojson'),nodes=await read('geoje-pilot-nodes.geojson'),turns=await read('geoje-pilot-turn-records.json');
assert.equal(links.type,'FeatureCollection');assert.equal(nodes.type,'FeatureCollection');
assert.equal(links.features.length,metadata.selectedCounts.links);assert.equal(nodes.features.length,metadata.selectedCounts.nodes);assert.equal(turns.length,metadata.selectedCounts.turnRecords);
assert.ok(links.features.length>0&&nodes.features.length>0);
const nodeMap=new Map<string,number[]>(),linkIds=new Set<string>();
const checkedPoint=(point:number[])=>{assert.ok(Array.isArray(point)&&point.length>=2&&point.every(Number.isFinite));assert.ok(point[0]>124&&point[0]<132&&point[1]>32&&point[1]<40);return point;};
for(const node of nodes.features){
  assert.equal(node.geometry.type,'Point');const id=String(node.properties.NODE_ID).trim();assert.ok(id&&!nodeMap.has(id));nodeMap.set(id,checkedPoint(node.geometry.coordinates));
}
const [x0,y0,x1,y1]=metadata.scopeBbox;
const polygon={type:'Polygon',coordinates:[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]]} as const;
let vertices=0,maxEndpointGapM=0;
for(const link of links.features){
  const id=String(link.properties.LINK_ID).trim();assert.ok(id&&!linkIds.has(id));linkIds.add(id);
  assert.ok(['LineString','MultiLineString'].includes(link.geometry.type));
  const parts:number[][][]=link.geometry.type==='LineString'?[link.geometry.coordinates]:link.geometry.coordinates;
  for(const part of parts){assert.ok(part.length>=2);for(const point of part){checkedPoint(point);vertices++;}}
  assert.ok(booleanIntersects(link.geometry,polygon as any),'선형이 조사 범위와 교차해야 합니다.');
  for(const [key,point] of [['F_NODE',parts[0][0]],['T_NODE',parts.at(-1)!.at(-1)!]] as [string,number[]][]){
    const node=nodeMap.get(String(link.properties[key]).trim());assert.ok(node,'필수 연결 노드 누락');
    const a=proj4('EPSG:4326',metadata.sourceCrsWkt,point),b=proj4('EPSG:4326',metadata.sourceCrsWkt,node);
    const distance=Math.hypot(a[0]-b[0],a[1]-b[1]);maxEndpointGapM=Math.max(maxEndpointGapM,distance);assert.ok(distance<=2,'연결 노드와 선형 끝점 간 2m 초과 차이');
  }
  assert.ok(!String(link.properties.ROAD_NAME??'').includes('\uFFFD'),'도로명 디코딩 대체문자');
}
for(const turn of turns)assert.ok(Object.values(turn).some(value=>linkIds.has(String(value).trim())));
assert.deepEqual(metadata.topology.missingNodeIds,[]);assert.deepEqual(metadata.topology.endpointMismatchOver2M,[]);
assert.equal(metadata.policy.liveImported,false);assert.equal(metadata.policy.currentClosureData,false);assert.equal(metadata.policy.underpassIdentityVerified,false);
const result={checkedAt:new Date().toISOString(),passed:true,scope:'Offline artifact consistency only; no API, server, deployment or soak access',links:linkIds.size,nodes:nodeMap.size,turnRecords:turns.length,vertices,maxEndpointGapM,checks:['feature counts','unique link/node IDs','finite WGS84 coordinate range','all links intersect analyst scope','all F/T node references exist','endpoints within 2m of referenced nodes','no road-name replacement characters','turn rows reference selected links','unverified semantic and production boundaries retained'],limitation:'Not a direction/turn-code review, license determination, flood truth or route-safety validation'};
await writeFile(join(folder,'artifact-validation.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
