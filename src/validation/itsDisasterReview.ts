// Offline evidence adapter only. Never imports provider clients or live routing.
import {nearestOnParts,type MetricRoad} from './pointRoadReview';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const own=(v:object,k:string)=>Object.prototype.hasOwnProperty.call(v,k);
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
const text=(v:unknown)=>v===null||v===undefined||v===''||typeof v==='string'&&v.trim().toLowerCase()==='null'?null:typeof v==='string'?v:null;
export function decodeDisasterPayload(value:unknown,httpStatus:number){
 const reasons:string[]=[],v=object(value)?value:null;
 const nested=!!v&&(own(v,'header')||own(v,'body')),flat=!!v&&['resultCode','totalCount','data'].some(k=>own(v,k));
 if(nested&&flat)reasons.push('ambiguous_mixed_envelopes');
 const header=nested&&v&&object(v.header)?v.header:v,body=nested&&v&&object(v.body)?v.body:v;
 const rows=body&&(nested?body.items:body.data),reportedCount=count(body?.totalCount);
 if(httpStatus!==200)reasons.push('http_failure');
 if(!header||(header.resultCode!==0&&header.resultCode!=='0'))reasons.push('provider_failure_or_missing_code');
 if(!Array.isArray(rows))reasons.push('rows_not_array');
 if(reportedCount===null)reasons.push('invalid_total_count');
 if(reportedCount!==null&&Array.isArray(rows)&&reportedCount!==rows.length)reasons.push('count_mismatch');
 return {accepted:reasons.length===0,envelope:nested?'header-body-items':'flat-data',reportedCount,rows:Array.isArray(rows)?rows:[],reasons,emptyIsNotSafe:true};
}
export function parseDisasterTime(v:unknown){
 const sourceText=v;if(text(v)===null)return {status:'missing',sourceText,calendarValid:false,precision:null,utc:null,timeZoneProviderConfirmed:false};
 if(typeof v!=='string'||!/^\d{12}(?:\d{2})?$/.test(v))return {status:'invalid-format',sourceText,calendarValid:false,precision:null,utc:null,timeZoneProviderConfirmed:false};
 const y=+v.slice(0,4),mo=+v.slice(4,6),d=+v.slice(6,8),h=+v.slice(8,10),mi=+v.slice(10,12),s=v.length===14?+v.slice(12,14):0;
 const probe=new Date(Date.UTC(y,mo-1,d,h,mi,s)),valid=y>=1900&&y<=2200&&probe.getUTCFullYear()===y&&probe.getUTCMonth()===mo-1&&probe.getUTCDate()===d&&probe.getUTCHours()===h&&probe.getUTCMinutes()===mi&&probe.getUTCSeconds()===s;
 // Date is used to validate the calendar only, not to assign the source timezone.
 return {status:!valid?'invalid-calendar':v.length===14?'calendar-valid-seconds':'minute-precision-unconfirmed',sourceText,calendarValid:valid,precision:v.length===14?'second':'minute-unconfirmed',utc:null,timeZoneProviderConfirmed:false};
}
function alias(r:Record<string,unknown>,names:string[]){
 const present=names.filter(k=>own(r,k)),values=present.map(k=>r[k]);
 return {value:values[0],present,conflict:values.some(v=>v!==values[0])};
}
function parseIds(v:unknown){
 if(text(v)===null)return {status:'missing',ids:[] as string[],duplicates:false};
 if(typeof v!=='string')return {status:'invalid',ids:[] as string[],duplicates:false};
 const ids=v.split(',').map(x=>x.trim());
 if(ids.some(x=>!/^\d{10}$/.test(x)))return {status:'invalid',ids:[] as string[],duplicates:false};
 return {status:'valid',ids,duplicates:new Set(ids).size!==ids.length};
}
export function reviewDisasterRecord(value:unknown,payloadAccepted=true){
 const base={status:'held' as const,payloadAccepted,navigationAuthorized:false,currentClosureVerified:false,actualRoadReopeningVerified:false,directionToNetworkVerified:false,controlExtentVerified:false,facilityAccessVerified:false,coordinateCrsProviderConfirmed:false,connectorGeometry:null};
 const reasons=['hazard_geometry_is_not_verified_control_extent','hazard_end_is_not_actual_road_reopening','source_timezone_and_per_event_update_unconfirmed'];
 if(!payloadAccepted)reasons.push('payload_not_accepted');
 if(!object(value))return {...base,recordValid:false,geometryValid:false,reasons:[...reasons,'record_not_object'],coordinates:[] as [number,number][],geometryType:null,links:parseIds(null),directionText:null,controlCode:null,start:parseDisasterTime(null),end:parseDisasterTime(null)};
 const r=value,required=['eventId','category','eventType','eventDetailType','status','startDate','endDate','linkId','roadName','roadNo','lanesBlockType','lanesBlocked','message','socName','socExtent'];
 const fieldsValid=required.every(k=>own(r,k)&&(r[k]===null||typeof r[k]==='string'));
 if(!fieldsValid)reasons.push('missing_or_invalid_core_fields');
 const type=alias(r,['locationInfoType','LocationInfoType']),location=alias(r,['locationInfo','LocationInfo']),direction=alias(r,['roadDrcType','roadDrc']);
 const aliasesTyped=[type,location,direction].every(a=>a.present.length>0&&a.present.every(k=>r[k]===null||typeof r[k]==='string'));
 if(!aliasesTyped)reasons.push('missing_or_invalid_alias_fields');
 if(!text(r.eventId))reasons.push('event_identity_missing');
 if(type.conflict||location.conflict||direction.conflict)reasons.push('conflicting_alias_values');
 const geometryType=text(type.value),locationText=text(location.value),coordinates:[number,number][]=[];
 let geometryValid=!!geometryType&&['1','2','3'].includes(geometryType)&&!!locationText;
 if(geometryValid){
  for(const token of locationText!.split(',')){
   const pair=token.trim().split(/\s+/);if(pair.length!==2||pair.some(x=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x))){geometryValid=false;break;}
   const [x,y]=pair.map(Number);if(!Number.isFinite(x)||!Number.isFinite(y)||x<124||x>132||y<32||y>39){geometryValid=false;break;}
   coordinates.push([x,y]);
  }
  if(geometryType==='1'&&coordinates.length!==1)geometryValid=false;
  if(geometryType==='2'&&(coordinates.length<2||coordinates.every(p=>p[0]===coordinates[0][0]&&p[1]===coordinates[0][1])))geometryValid=false;
  if(geometryType==='3'){
   const first=coordinates[0],last=coordinates.at(-1);if(coordinates.length<4||!first||!last||first[0]!==last[0]||first[1]!==last[1]||new Set(coordinates.map(p=>p.join(','))).size<3)geometryValid=false;
   reasons.push('polygon_ring_topology_and_scope_unverified');
  }
 }
 if(!geometryValid)reasons.push('invalid_or_missing_geometry_no_repair');
 if(own(r,'locationGeometry')&&text(r.locationGeometry)!==null)reasons.push('additional_geometry_format_unverified');
 const links=parseIds(r.linkId);if(links.status!=='valid')reasons.push('link_id_'+links.status);if(links.duplicates)reasons.push('duplicate_link_references');
 const directionText=text(direction.value);if(!directionText)reasons.push('direction_missing');else reasons.push('direction_text_not_mapped_to_F_T');
 const controlCode=text(r.lanesBlockType);
 if(controlCode===null||controlCode==='0')reasons.push('control_unknown_not_no_control');else if(controlCode==='2')reasons.push('control_code_2_document_conflict');else if(!['1','3','4','5','6'].includes(controlCode))reasons.push('unknown_control_code');
 const start=parseDisasterTime(r.startDate),end=parseDisasterTime(r.endDate);
 if(start.status!=='calendar-valid-seconds')reasons.push('start_'+start.status);
 if(end.status!=='calendar-valid-seconds')reasons.push('end_'+end.status);
 if(start.status==='calendar-valid-seconds'&&end.status==='calendar-valid-seconds'&&String(r.endDate)<String(r.startDate))reasons.push('end_before_start');
 const supported=r.category==='D'&&['D03','D04','D06','D07'].includes(String(r.eventType));if(!supported)reasons.push('unsupported_disaster_category_or_type');
 if(r.eventType==='D03')reasons.push('underpass_flood_risk_not_confirmed_inundation');
 if(r.eventType==='D04')reasons.push('river_warning_not_confirmed_road_closure');
 const knownStatuses:Record<string,string[]>={D03:['발표','대치','해제','대치해제','연장','변경','변경해제'],D04:['발표','해제'],D06:['1','2','3'],D07:['1','2','3']};
 const sourceStatusKnown=typeof r.status==='string'&&!!knownStatuses[String(r.eventType)]?.includes(r.status);
 if(!sourceStatusKnown)reasons.push('source_status_undocumented_or_missing_no_inferred_mapping');
 if(controlCode==='1')reasons.push('historical_no_control_code_is_not_current_safe_access');
 return {...base,recordValid:fieldsValid&&aliasesTyped&&!!text(r.eventId)&&supported&&!type.conflict&&!location.conflict&&!direction.conflict,geometryValid,geometryType,coordinates,links,directionText,controlCode,start,end,sourceStatusKnown,sourceStatusText:r.status,aliasFields:{type:type.present,location:location.present,direction:direction.present},reasons};
}
export function reviewDisasterRoadReferences(review:ReturnType<typeof reviewDisasterRecord>,roads:MetricRoad[],project:(p:[number,number])=>[number,number]){
 const reasons:string[]=[],matches:Array<{id:string;status:string;distanceM:number|null;topologyConsistent:boolean}>=[];
 const point=review.geometryValid&&review.geometryType==='1'?review.coordinates[0]:null;
 let metric:[number,number]|null=null;if(point)try{const p=project(point);if(p.length===2&&p.every(Number.isFinite))metric=p;}catch{}
 for(const id of review.links.ids){
  const selected=roads.filter(r=>r.id===id);if(selected.length!==1){matches.push({id,status:selected.length?'ambiguous-id':'id-not-found',distanceM:null,topologyConsistent:false});continue;}
  const road=selected[0];let distanceM:number|null=null;try{if(metric)distanceM=nearestOnParts(metric,road.parts).distanceM;}catch{reasons.push('invalid_original_road_geometry');}
  const topologyConsistent=road.topology.nodeReferencesPresent&&road.topology.endpointsWithin2m;
  matches.push({id,status:review.payloadAccepted&&review.recordValid&&metric&&distanceM!==null&&distanceM<=200&&topologyConsistent?'point-reference-corroborated':metric?'point-reference-unconfirmed':'id-only-no-extent-verification',distanceM,topologyConsistent});
 }
 if(!review.links.ids.length)reasons.push('no_literal_link_id_no_fallback_binding');
 if(!metric)reasons.push('point_projection_unavailable_or_non_point_geometry');
 return {status:'held' as const,matches,reasons,navigationAuthorized:false,actualControlExtentVerified:false,actualRoadReopeningVerified:false};
}
