import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as shapefile from 'shapefile';
import proj4 from 'proj4';
import booleanIntersects from '@turf/boolean-intersects';

const app=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(app,'../../..');
if(!process.argv[2]||!process.argv[3])throw new Error('원본 SHP 폴더와 조사 출력 폴더를 명시하세요.');
const input=resolve(process.argv[2]),out=resolve(process.argv[3]);await mkdir(out,{recursive:true});
const wkt=(await readFile(join(input,'MOCT_LINK.prj'),'utf8')).trim();
if(wkt!==(await readFile(join(input,'MOCT_NODE.prj'),'utf8')).trim())throw new Error('노드·링크 좌표계가 다릅니다.');
if(!/ITRF2000_Central_Belt_60/.test(wkt)||!/False_Easting",200000/.test(wkt)||!/False_Northing",600000/.test(wkt))throw new Error('검토되지 않은 좌표계: 추정 변환 금지');
const scope=JSON.parse(await readFile(resolve(root,'04_데이터_가공/거제_시범지역_2026-09-06/pilot_scope.geojson'),'utf8'));
const bbox=scope.features[0].properties.bbox as number[],polygon=scope.features[0].geometry;
const project=(point:number[])=>proj4('EPSG:4326',wkt,point),unproject=(point:number[])=>proj4(wkt,'EPSG:4326',point);
const corners=[[bbox[0],bbox[1]],[bbox[0],bbox[3]],[bbox[2],bbox[1]],[bbox[2],bbox[3]]].map(project);
const extent=[Math.min(...corners.map(p=>p[0]))-100,Math.min(...corners.map(p=>p[1]))-100,Math.max(...corners.map(p=>p[0]))+100,Math.max(...corners.map(p=>p[1]))+100];
const sample=project([128.62,34.88]),roundTrip=unproject(sample);
if(Math.abs(roundTrip[0]-128.62)>1e-8||Math.abs(roundTrip[1]-34.88)>1e-8)throw new Error('좌표계 왕복 변환 실패');
const lines=(g:any):number[][][]=>g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
const rawRoads:any[]=[],links:any[]=[],requiredNodes=new Set<string>();let scannedLinks=0,nullLinkGeometries=0;
const source=await shapefile.open(join(input,'MOCT_LINK.shp'),join(input,'MOCT_LINK.dbf'),{encoding:'euc-kr'});
while(true){
  const record=await source.read();if(record.done)break;scannedLinks++;
  if(scannedLinks%300000===0)console.log(JSON.stringify({stage:'links',scanned:scannedLinks,selected:links.length}));
  const feature=record.value as any,g=feature.geometry;if(!g){nullLinkGeometries++;continue;}
  const parts=lines(g);if(!parts.length)throw new Error('도로 선형이 아닌 도형');
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const line of parts)for(const p of line){minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);}
  if(maxX<extent[0]||minX>extent[2]||maxY<extent[1]||minY>extent[3])continue;
  const converted=parts.map(line=>line.map(p=>unproject(p)));
  if(converted.flat().some(p=>!Number.isFinite(p[0])||!Number.isFinite(p[1])||p[0]<124||p[0]>132||p[1]<32||p[1]>40))throw new Error('국내 범위를 벗어난 좌표: CRS 확인 필요');
  const geometry=g.type==='LineString'?{type:'LineString',coordinates:converted[0]}:{type:'MultiLineString',coordinates:converted};
  if(!booleanIntersects(geometry as any,polygon))continue;
  const properties=Object.fromEntries(Object.entries(feature.properties).map(([k,v])=>[k,typeof v==='string'?v.trim():v]));
  if(!properties.LINK_ID||!properties.F_NODE||!properties.T_NODE)throw new Error('공식 링크/노드 ID 누락');
  links.push({type:'Feature',properties,geometry});rawRoads.push({properties,parts});
  requiredNodes.add(String(properties.F_NODE));requiredNodes.add(String(properties.T_NODE));
}
if(new Set(links.map(f=>String(f.properties.LINK_ID))).size!==links.length)throw new Error('중복 링크 ID');
const nodes:any[]=[],rawNodes=new Map<string,number[]>();let scannedNodes=0;
const nodeSource=await shapefile.open(join(input,'MOCT_NODE.shp'),join(input,'MOCT_NODE.dbf'),{encoding:'euc-kr'});
while(true){
  const record=await nodeSource.read();if(record.done)break;scannedNodes++;
  const feature=record.value as any,id=String(feature.properties?.NODE_ID??'').trim();
  if(!requiredNodes.has(id))continue;
  if(feature.geometry?.type!=='Point'||rawNodes.has(id))throw new Error('노드 위치·ID 불일치');
  rawNodes.set(id,feature.geometry.coordinates);
  nodes.push({type:'Feature',properties:feature.properties,geometry:{type:'Point',coordinates:unproject(feature.geometry.coordinates)}});
}
const missingNodes=[...requiredNodes].filter(id=>!rawNodes.has(id)),endpointMismatches:any[]=[];
for(const road of rawRoads){
  const first=road.parts[0][0],last=road.parts.at(-1)!.at(-1)!;
  for(const [key,point] of [['F_NODE',first],['T_NODE',last]] as [string,number[]][]){
    const node=rawNodes.get(String(road.properties[key]));if(node&&Math.hypot(point[0]-node[0],point[1]-node[1])>2)
      endpointMismatches.push({linkId:road.properties.LINK_ID,nodeId:road.properties[key],distanceM:Math.hypot(point[0]-node[0],point[1]-node[1])});
  }
}
const selectedLinkIds=new Set(links.map(f=>String(f.properties.LINK_ID))),turns:any[]=[];
const turnSource=await shapefile.openDbf(join(input,'TURNINFO.dbf'),{encoding:'euc-kr'});let scannedTurns=0;
while(true){const record=await turnSource.read();if(record.done)break;scannedTurns++;if(Object.values(record.value!).some(v=>selectedLinkIds.has(String(v).trim())))turns.push(record.value);}
const pointDistance=(point:number[],line:number[][])=>{
  let best=Infinity;for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],dx=b[0]-a[0],dy=b[1]-a[1],denom=dx*dx+dy*dy;
    const t=denom?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/denom)):0;
    best=Math.min(best,Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy));
  }return best;
};
const inventory=JSON.parse(await readFile(join(app,'public/data/underpass-inventory.v1.json'),'utf8'));
const endpointCandidates=inventory.items.map((item:any)=>({name:item.name,quality:item.quality,
  endpoints:['start','end'].map(key=>{
    const p=item[key],inScope=p.lng>=bbox[0]&&p.lng<=bbox[2]&&p.lat>=bbox[1]&&p.lat<=bbox[3];
    const near=inScope?rawRoads.map(road=>({linkId:road.properties.LINK_ID,roadName:road.properties.ROAD_NAME,
      projectedDistanceM:Math.round(Math.min(...road.parts.map(line=>pointDistance(project([p.lng,p.lat]),line)))*10)/10}))
      .sort((a,b)=>a.projectedDistanceM-b.projectedDistanceM).slice(0,3):[];
    return {endpoint:key,inAnalystScope:inScope,candidates:near,identityConfirmed:false};
  })}));
const hashFile=async(path:string)=>{const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');};
const files:Record<string,string>={};for(const name of ['MOCT_LINK.shp','MOCT_LINK.dbf','MOCT_LINK.prj','MOCT_NODE.shp','MOCT_NODE.dbf','MOCT_NODE.prj','TURNINFO.dbf','MULTILINK.dbf'])files[name]=await hashFile(join(input,name));
const metadata={checkedAt:new Date().toISOString(),sourceUrl:'https://www.its.go.kr/opendata/nodelinkFileSDownload/DF_221/0',
  listedReleaseDate:'2026-10-14',zipSha256:'ccddb655a96a4544cf71fbd91715aa4b2d0a617f92aa1b89a0cfc062118b70f3',sourceFilesSha256:files,
  sourceCrsWkt:wkt,sourceCrsAuthority:'WKT used verbatim; no EPSG authority is present in source PRJ',outputCrs:'WGS84 longitude/latitude (GeoJSON)',
  scopeBbox:bbox,scopeMeaning:scope.features[0].properties.meaning,sourceDbfEncoding:'euc-kr (WHATWG Windows-949-compatible decoder)',
  sourceCounts:{links:scannedLinks,nodes:scannedNodes,turnRecords:scannedTurns,nullLinkGeometries},
  selectedCounts:{links:links.length,nodes:nodes.length,turnRecords:turns.length},
  topology:{missingNodeIds:missingNodes,endpointMismatchOver2M:endpointMismatches},underpassEndpointCandidates:endpointCandidates,
  policy:{liveImported:false,productionChanged:false,soakChanged:false,synthetic:false,officialGeometry:true,
    currentClosureData:false,underpassIdentityVerified:false,routeDirectionAndTurnSemanticsVerified:false,redistributionLicenseReviewed:false},
  limitations:['Selected by analyst bbox, not a complete Geoje administrative road inventory','Full intersecting features retained, not clipped at bbox','Geometric proximity does not prove an underpass entrance/link identity','Release date is not proof of historical road existence','Direction, turn-restriction code semantics and redistribution terms still require review','No current flood/closure truth or field safety validation']};
await writeFile(join(out,'geoje-pilot-links.geojson'),JSON.stringify({type:'FeatureCollection',features:links}));
await writeFile(join(out,'geoje-pilot-nodes.geojson'),JSON.stringify({type:'FeatureCollection',features:nodes}));
await writeFile(join(out,'geoje-pilot-turn-records.json'),JSON.stringify(turns,null,2));
await writeFile(join(out,'road-geometry-acquisition.json'),JSON.stringify(metadata,null,2));
const x=(lon:number)=>40+(lon-bbox[0])/(bbox[2]-bbox[0])*900,y=(lat:number)=>40+(bbox[3]-lat)/(bbox[3]-bbox[1])*600;
const svgLines=links.flatMap(f=>lines(f.geometry).map(line=>`<polyline fill="none" stroke="#285c8e" stroke-width="1" points="${line.map(p=>x(p[0]).toFixed(1)+','+y(p[1]).toFixed(1)).join(' ')}"/>`)).join('');
const points=inventory.items.flatMap((item:any)=>['start','end'].filter(k=>item[k].lng>=bbox[0]&&item[k].lng<=bbox[2]&&item[k].lat>=bbox[1]&&item[k].lat<=bbox[3]).map(k=>`<circle cx="${x(item[k].lng)}" cy="${y(item[k].lat)}" r="4" fill="#e68a18"><title>${item.name} ${k}: 등록 끝점, 실제 진입부 미확인</title></circle>`)).join('');
await writeFile(join(out,'도로선형_검토지도.html'),`<!doctype html><html lang="ko"><meta charset="utf-8"><title>RainPath 공식 도로 선형 검토</title><style>body{font:16px/1.8 'Malgun Gothic',sans-serif;max-width:1050px;margin:40px auto;padding:0 20px;color:#19334b}svg{width:100%;border:1px solid #ccd8e2;background:#fafcfe}p{padding:12px;background:#eef5ff}</style><h1>고현·장평 공식 도로 선형 · 조사 전용</h1><p>ITS 2026-10-14 배포 원본에서 분석가 지정 범위와 교차하는 도로 ${links.length}개, 연결 노드 ${nodes.length}개를 추출했습니다. 파랑: 실제 배포 선형, 주황: 기존 지하차도 등록 끝점(실제 진입부 아님). 현재 통제·침수 상태나 안전한 경로를 나타내지 않습니다.</p><svg viewBox="0 0 980 680" role="img" aria-label="고현·장평의 공식 도로 선형과 지하차도 등록 끝점"><rect x="40" y="40" width="900" height="600" fill="none" stroke="#aabccc"/>${svgLines}${points}</svg><p>이 범위는 행정경계·안전구역이 아닙니다. 근접 링크를 지하차도 소속 도로로 자동 확정하지 않았고, 운영 경로·진행 중 검증에는 반영하지 않았습니다. 누락 노드 ${missingNodes.length}개, 노드/선형 끝점 2m 초과 불일치 ${endpointMismatches.length}개. 방향·회전제한 의미와 이용조건 검토가 더 필요합니다.</p><a href="road-geometry-acquisition.json">원본 해시·좌표계·추출 결과·끝점 근접 후보</a></html>`);
console.log(JSON.stringify({out,scannedLinks,scannedNodes,selectedLinks:links.length,selectedNodes:nodes.length,selectedTurnRecords:turns.length,missingNodes:missingNodes.length,endpointMismatchOver2M:endpointMismatches.length,liveImported:false}));
