import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseKakaoRoutes} from '../src/server/kakaoRoutes';
import {selectRoute,intersectsHazard,hazardFootprint} from '../src/domain/routing';
import type {RiskZone,RouteCandidate} from '../src/types';
const now=Date.parse('2026-10-14T17:00:00+09:00'),at=new Date(now).toISOString();
const options={trafficOk:true,trafficAt:at,severeRain:false,now};
// All coordinates/roads/polygons below are deliberately synthetic test-only data.
const road=(vertices:number[],name='시험도로')=>({name,vertexes:vertices,distance:100,duration:10});
const raw=(roads:any[])=>({routes:[{result_code:0,summary:{distance:200,duration:30},sections:[{roads}]}]});
const standard=()=>raw([road([128,35,128.001,35]),road([128.001,35,128.002,35])]);
const pointZone:RiskZone={id:'test-hazard',name:'합성침수',type:'침수',lat:35,lng:128.0015,radius:0,description:'합성 동작 시험',approximate:true};
const square=(x:number,y:number,size=.01)=>[[x,y],[x+size,y],[x+size,y+size],[x,y+size],[x,y]];
const polygon:RiskZone={...pointZone,lat:35.005,lng:128.005,geometryKind:'polygon',footprint:{type:'Polygon',coordinates:[square(128,35),square(128.003,35.003,.004)]}};
const path=(lng:number,lat:number,lng2:number,lat2:number)=>[{lng,lat},{lng:lng2,lat:lat2}];

test('Kakao detailed road chunks and every vertex remain individually auditable',()=>{
  const [c]=parseKakaoRoutes(standard());assert.equal(c.path.length,4);assert.equal(c.roadSegments?.length,2);assert.deepEqual(c.geometryIssues,[]);
  const r=selectRoute([c],[pointZone],options);assert.equal(r.status,'blocked');assert.equal(r.candidates[0].segmentChecks?.[0].status,'non-overlap');assert.equal(r.candidates[0].segmentChecks?.[1].status,'blocked');
});
test('odd coordinate arrays invalidate the candidate instead of dropping the last value',()=>{
  const [c]=parseKakaoRoutes(raw([road([128,35,128.001,35,128.002])]));assert.equal(c.status,'unverified');assert.deepEqual(c.path,[]);assert.equal(selectRoute([c],[],options).status,'unverified');
});
test('missing chunk never creates a bridge across roads before and after the missing data',()=>{
  const [c]=parseKakaoRoutes(raw([road([128,35,128.001,35]),{},road([128.002,35,128.003,35])]));assert.equal(c.status,'unverified');assert.deepEqual(c.path,[]);
});
test('disconnected road chunks and section boundaries cannot authorize a route',()=>{
  const p=standard();p.routes[0].sections.push({roads:[road([128.003,35,128.004,35])]});const [c]=parseKakaoRoutes(p);assert.ok(c.geometryIssues?.some(x=>/连接|연결/.test(x)));assert.deepEqual(selectRoute([c],[],options).path,[]);
});
test('non-numeric or reversed-axis provider vertices fail closed',()=>{
  for(const vertices of [[128,35,128.001,NaN],['128',35,128.001,35],[35,128,35.001,128]]){const [c]=parseKakaoRoutes(raw([road(vertices as number[])]));assert.equal(c.status,'unverified');assert.deepEqual(c.path,[]);}
});
test('missing route summary or nonpositive duration does not become a one-minute valid route',()=>{
  const p:any=standard();delete p.routes[0].summary;assert.equal(parseKakaoRoutes(p)[0].status,'unverified');
  p.routes[0].summary={distance:200,duration:0};assert.equal(parseKakaoRoutes(p)[0].status,'unverified');
});
test('one malformed alternative does not suppress an independently verified alternative',()=>{
  const p=standard();p.routes.push(raw([road([128,35,128.001])]).routes[0]);const r=selectRoute(parseKakaoRoutes(p),[],options);assert.equal(r.status,'candidate');assert.equal(r.candidates[1].status,'unverified');
});
test('known blocked candidate plus unverifiable alternative is not misreported as all routes blocked',()=>{
  const p=standard();p.routes.push(raw([road([128,35,128.001])]).routes[0]);const r=selectRoute(parseKakaoRoutes(p),[pointZone],options);assert.equal(r.status,'unverified');assert.deepEqual(r.path,[]);
});
test('the tested per-road geometry must exactly reconstruct the displayed full path',()=>{
  const [c]=parseKakaoRoutes(standard());c.path[0]={lng:128.1,lat:35.1};assert.equal(selectRoute([c],[],options).status,'unverified');
});
test('polygon hole is not automatically filled in as flooded, including a single queried point',()=>{
  assert.equal(intersectsHazard(path(128.004,35.005,128.006,35.005),polygon,0),false);
  assert.equal(intersectsHazard([{lat:35.005,lng:128.005}],polygon,0),false);
  assert.equal(intersectsHazard(path(128.002,35.005,128.004,35.005),polygon,0),true);
});
test('exact polygon boundary and collinear line overlap count as intersections',()=>{
  assert.equal(intersectsHazard(path(128,35,128.002,35),polygon,0),true);
  const line:RiskZone={...pointZone,footprint:{type:'LineString',coordinates:[[128,35],[128.002,35]]}};
  assert.equal(intersectsHazard(path(128.001,35,128.003,35),line,0),true);
});
test('separate polygon areas and line components are not joined by fabricated edges',()=>{
  const multi:RiskZone={...pointZone,footprint:{type:'MultiPolygon',coordinates:[[square(128,35,.002)],[square(128.008,35,.002)]]}};
  assert.equal(intersectsHazard(path(128.004,35.001,128.006,35.001),multi,0),false);
  assert.equal(intersectsHazard(path(128.007,35.001,128.009,35.001),multi,0),true);
  const lines:RiskZone={...pointZone,footprint:{type:'MultiLineString',coordinates:[[[128,35],[128.002,35]],[[128.008,35],[128.01,35]]]}};
  assert.equal(intersectsHazard(path(128.005,34.999,128.005,35.001),lines,0),false);
});
test('self-crossing or malformed polygons make overall road evidence unverified',()=>{
  const bad:RiskZone={...pointZone,footprint:{type:'Polygon',coordinates:[[[128,35],[128.01,35.01],[128.01,35],[128,35.01],[128,35]]]}};
  assert.throws(()=>hazardFootprint(bad));const r=selectRoute(parseKakaoRoutes(standard()),[bad],options);assert.equal(r.status,'unverified');assert.deepEqual(r.path,[]);
});
test('negative/invalid hazard radius cannot appear as non-overlap',()=>{
  for(const radius of [-1,NaN,Infinity])assert.equal(selectRoute(parseKakaoRoutes(standard()),[{...pointZone,radius}],options).status,'unverified');
});
test('facility access connector is inspected and explicitly not claimed as a verified road',()=>{
  const r=selectRoute(parseKakaoRoutes(standard()),[pointZone],{...options,destination:{lng:128.0015,lat:35}});
  const access=r.candidates[0].segmentChecks?.find(c=>c.scope==='access-connector');assert.equal(access?.status,'blocked');assert.match(access?.roadName??'',/실제 진입로 확인 아님/);
});
test('rain-triggered underpass name rejection is attached to the exact road chunk',()=>{
  const p=standard();p.routes[0].sections[0].roads[1].name='시험 지하차도';const r=selectRoute(parseKakaoRoutes(p),[],{...options,severeRain:true});
  assert.equal(r.status,'blocked');assert.equal(r.candidates[0].segmentChecks?.[1].underpassByName,true);assert.equal(r.safetyChecks?.find(c=>c.id==='underpass')?.status,'blocked');
});
test('missing/stale traffic makes per-road non-overlap unknown, not a green pass',()=>{
  for(const override of [{trafficOk:false},{trafficAt:'2026-10-13T00:00:00Z'}]){const r=selectRoute(parseKakaoRoutes(standard()),[],{...options,...override});assert.equal(r.status,'unverified');assert.ok(r.candidates[0].segmentChecks?.every(c=>c.status==='unverified'));assert.equal(r.safetyChecks?.find(c=>c.id==='overlap')?.status,'unknown');}
});
test('explicitly malformed footprint cannot fall back to an invented point radius',()=>{
  assert.throws(()=>hazardFootprint({...pointZone,footprint:null} as any));
  assert.throws(()=>hazardFootprint({...pointZone,geometryKind:'unknown'} as any));
});
