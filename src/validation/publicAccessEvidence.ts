// Offline public-reference validation. A planned route or nearby registered
// point does not establish an evacuation entrance, direction or current access.
import {nearestOnParts,type MetricXY} from './pointRoadReview';
export const PUBLIC_ACCESS_REVIEW_POLICY={endpointRadiusM:50,screenEnvelope:[126.7,37.4,127.3,37.75] as const};
export function parseSourceNumber(value:unknown):number|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 if(typeof value==='string'&&!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
export function screenSourceFacility(value:Record<string,unknown>,project:(point:[number,number])=>[number,number]){
 const lng=parseSourceNumber(value.XCORD),lat=parseSourceNumber(value.YCORD),x=parseSourceNumber(value.XX),y=parseSourceNumber(value.YY),reasons:string[]=[];
 if([lng,lat,x,y].some(n=>n===null))reasons.push('missing_or_non_numeric_coordinate_pair');
 let discrepancyM:number|null=null;
 if(!reasons.length){
  if(lng!<126.7||lng!>127.3||lat!<37.4||lat!>37.75)reasons.push('outside_analyst_seoul_screen_not_official_boundary_test');
  try{const p=project([lng!,lat!]);if(!p.every(Number.isFinite))throw Error();discrepancyM=Math.hypot(p[0]-x!,p[1]-y!);if(discrepancyM>1)reasons.push('geographic_projected_pair_disagrees_over_1m');}catch{reasons.push('coordinate_transformation_failed');}
 }
 return {usableForLocalProximity:reasons.length===0,point:reasons.length?null:[x!,y!] as [number,number],discrepancyM,reasons,status:'held' as const,entranceVerified:false,currentOpeningVerified:false,navigationAuthorized:false,coordinateInterpretation:'XCORD/YCORD as geographic candidate; XX/YY as catalog-EPSG:5186 candidate. Agreement is not field-role or positional-accuracy certification.'};
}
export function reviewPlannedPath(input:{id:string;parts:MetricXY[][];crsDeclared:boolean;embeddedPrj:boolean},facilities:{id:string;point:MetricXY}[],radiusM=PUBLIC_ACCESS_REVIEW_POLICY.endpointRadiusM){
 const base={id:input.id,status:'held' as const,entranceVerified:false,directionVerified:false,currentAccessVerified:false,navigationAuthorized:false,connectorGeometry:null,declaredCrsOnly:!input.embeddedPrj};
 if(!Number.isFinite(radiusM)||radiusM<=0||radiusM>200)throw Error('INVALID_ENDPOINT_REVIEW_RADIUS');
 if(!input.crsDeclared)return {...base,geometryUsable:false,reasons:['source_crs_unknown'],endpointCandidates:[]};
 try{nearestOnParts([0,0],input.parts);}catch{return {...base,geometryUsable:false,reasons:['source_geometry_invalid'],endpointCandidates:[]};}
 const endpoints=input.parts.flatMap((line,part)=>[{part,end:'start',point:line[0]},{part,end:'end',point:line.at(-1)!}]);
 const seen=new Set<string>(),duplicates=new Set<string>();for(const f of facilities){if(seen.has(f.id))duplicates.add(f.id);seen.add(f.id);}
 const endpointCandidates=endpoints.map(e=>{const candidates=facilities.filter(f=>f.id&&!duplicates.has(f.id)&&f.point?.length===2&&f.point.every(Number.isFinite)).map(f=>({facilityId:f.id,distanceM:Math.hypot(f.point[0]-e.point[0],f.point[1]-e.point[1])})).filter(f=>f.distanceM<=radiusM).sort((a,b)=>a.distanceM-b.distanceM||a.facilityId.localeCompare(b.facilityId));return {part:e.part,end:e.end,candidateCount:candidates.length,candidates:candidates.slice(0,3)};});
 return {...base,geometryUsable:true,reasons:['planned_line_is_not_current_walkability','line_vertex_order_is_not_verified_evacuation_direction','facility_point_is_not_entrance','source_foreign_key_semantics_unverified',...(duplicates.size?['duplicate_facility_ids_excluded_from_candidate_identity']:[]),...(input.embeddedPrj?[]:['crs_from_public_catalog_without_embedded_prj'])],endpointCandidates};
}
