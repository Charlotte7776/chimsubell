// Offline evidence review only. Never imported by the live router. Metric
// proximity is a shortlist, not proof of control extent, level or an entrance.
export type MetricXY=readonly [number,number];
export interface MetricRoad {
 id:string;from:string;to:string;name:string;crsId:string;parts:MetricXY[][];
 topology:{nodeReferencesPresent:boolean;endpointsWithin2m:boolean};
}
export interface MetricProbe {
 id:string;kind:'control-point'|'facility-register'|'facility-entrance';point:MetricXY;crsId:string;roadName?:string;
}
export const POINT_ROAD_REVIEW_POLICY={radiusM:200,nearM:30,maxCandidates:5} as const;
const validXY=(p:unknown):p is MetricXY=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v));
export const normalizeRoadName=(value:string)=>typeof value==='string'?value.normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g,''):'';
export function nearestOnParts(point:MetricXY,parts:MetricXY[][]){
 if(!validXY(point)||!Array.isArray(parts)||!parts.length||parts.some(line=>!Array.isArray(line)||line.length<2||line.some(p=>!validXY(p))))throw Error('INVALID_METRIC_GEOMETRY');
 let distanceM=Infinity,partIndex=-1,segmentIndex=-1,nearest:MetricXY|undefined;
 for(let k=0;k<parts.length;k++)for(let i=1;i<parts[k].length;i++){
  const a=parts[k][i-1],b=parts[k][i],dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy;
  if(!length2)continue;
  const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/length2)),q:[number,number]=[a[0]+t*dx,a[1]+t*dy],d=Math.hypot(point[0]-q[0],point[1]-q[1]);
  if(d<distanceM){distanceM=d;partIndex=k;segmentIndex=i-1;nearest=q;}
 }
 if(!nearest)throw Error('ZERO_LENGTH_METRIC_GEOMETRY');return {distanceM,nearest,partIndex,segmentIndex};
}
export function reviewPointRoad(probe:MetricProbe,roads:MetricRoad[],policy:{radiusM:number;nearM:number;maxCandidates:number}=POINT_ROAD_REVIEW_POLICY){
 if(!Number.isFinite(policy.radiusM)||policy.radiusM<=0||policy.radiusM>2000||!Number.isFinite(policy.nearM)||policy.nearM<0||policy.nearM>policy.radiusM||!Number.isSafeInteger(policy.maxCandidates)||policy.maxCandidates<1||policy.maxCandidates>50)throw Error('INVALID_REVIEW_POLICY');
 const base={id:probe?.id??'',status:'held' as const,navigationAuthorized:false as const,controlExtentVerified:false as const,entranceConnectionVerified:false as const,connectorGeometry:null};
 const crsValid=(v:unknown)=>typeof v==='string'&&/^source-prj-sha256:[0-9a-f]{64}$/.test(v);
 if(!probe||!probe.id||!['control-point','facility-register','facility-entrance'].includes(probe.kind)||!validXY(probe.point)||!crsValid(probe.crsId))return {...base,reviewSignal:'invalid-probe',reasons:['invalid_metric_probe_or_crs'],candidates:[],candidateCount:0,invalidRoadCount:0,exactNameNearCount:0,truncated:false};
 const duplicates=new Set<string>(),seen=new Set<string>();for(const r of roads){if(r?.id&&seen.has(r.id))duplicates.add(r.id);if(r?.id)seen.add(r.id);}
 let invalidRoadCount=0;const candidates:Array<{linkId:string;from:string;to:string;roadName:string;distanceM:number;nameMatches:boolean;nodeReferencesPresent:boolean;endpointsWithin2m:boolean;partIndex:number;segmentIndex:number}>=[];
 const name=normalizeRoadName(probe.roadName??'');
 for(const road of roads){
  if(!road||!road.id||!road.from||!road.to||typeof road.name!=='string'||duplicates.has(road.id)||road.crsId!==probe.crsId){invalidRoadCount++;continue;}
  try{const nearest=nearestOnParts(probe.point,road.parts);if(nearest.distanceM>policy.radiusM)continue;
   candidates.push({linkId:road.id,from:road.from,to:road.to,roadName:road.name,distanceM:nearest.distanceM,nameMatches:!!name&&name===normalizeRoadName(road.name),nodeReferencesPresent:road.topology?.nodeReferencesPresent===true,endpointsWithin2m:road.topology?.endpointsWithin2m===true,partIndex:nearest.partIndex,segmentIndex:nearest.segmentIndex});
  }catch{invalidRoadCount++;}
 }
 candidates.sort((a,b)=>a.distanceM-b.distanceM||a.linkId.localeCompare(b.linkId));
 const near=candidates.filter(c=>c.distanceM<=policy.nearM),exactNameNearCount=near.filter(c=>c.nameMatches).length;
 const reasons=probe.kind==='control-point'?['point_is_not_control_segment','direction_and_vertical_level_unverified','incident_id_is_not_official_road_link_id']:probe.kind==='facility-register'?['registered_point_is_not_verified_entrance','walking_crossings_barriers_and_last_access_unverified','current_opening_and_access_unverified']:['entrance_role_alone_does_not_verify_access_path','walking_crossings_barriers_and_last_access_unverified'];
 if(!candidates.length)reasons.push(invalidRoadCount?'no_usable_geometry_after_input_review':'no_geometry_in_review_radius_not_proof_of_no_road');
 if(near.length>1)reasons.push('multiple_nearby_links_or_levels');if(probe.kind==='control-point'&&!exactNameNearCount)reasons.push('no_exact_road_name_within_near_radius');
 if(candidates.some(c=>!c.nodeReferencesPresent||!c.endpointsWithin2m))reasons.push('source_topology_review_required');
 if(invalidRoadCount)reasons.push('invalid_road_inputs_preserved_as_uncertainty');
 return {...base,reviewSignal:!candidates.length?'no-local-candidate':exactNameNearCount===1?'one-near-named-candidate':exactNameNearCount>1?'multiple-near-named-candidates':near.length?'near-geometric-candidates':'distant-geometric-candidates',reasons,candidates:candidates.slice(0,policy.maxCandidates),candidateCount:candidates.length,invalidRoadCount,exactNameNearCount,truncated:candidates.length>policy.maxCandidates};
}
