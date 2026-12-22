// Local saved-response verification only. Never import into live routing.
import {nearestOnParts,normalizeRoadName,type MetricRoad,type MetricXY} from './pointRoadReview';
import {parseItsTime} from './itsHistoricalLinkReview';

export const ITS_LIVE_FIELDS=['type','eventType','eventDetailType','startDate','coordX','coordY','linkId','roadName','roadNo','roadDrcType','lanesBlockType','lanesBlocked','message','endDate'] as const;
type LiveRecord=Record<(typeof ITS_LIVE_FIELDS)[number],string>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const has=(v:object,k:string)=>Object.prototype.hasOwnProperty.call(v,k);
export function parseItsApiTime(value:unknown){
  if(value==='')return {status:'missing' as const,utc:null,sourceText:value};
  if(typeof value!=='string'||!/^\d{14}$/.test(value))return {status:'invalid' as const,utc:null,sourceText:value};
  const formatted=`${value.slice(0,4)}-${value.slice(4,6)}-${value.slice(6,8)} ${value.slice(8,10)}:${value.slice(10,12)}:${value.slice(12,14)}`;
  const t=parseItsTime(formatted);
  return {status:t.status,utc:t.utc,sourceText:value,timeZoneInterpretation:'Asia/Seoul interpretation for local review; API format does not explicitly declare timezone',timeZoneProviderConfirmed:false};
}
export function decodeItsLivePayload(value:unknown,httpStatus:number){
  const reasons:string[]=[];
  if(httpStatus!==200)reasons.push('http_response_not_success');
  const header=object(value)&&object(value.header)?value.header:null,body=object(value)&&object(value.body)?value.body:null;
  const success=!!header&&(header.resultCode==='0'||header.resultCode===0);
  if(!success)reasons.push('provider_success_code_missing_or_failed');
  const rows=body&&Array.isArray(body.items)?body.items:[];
  if(!body||!Array.isArray(body.items))reasons.push('items_must_be_array');
  const rawCount=body?.totalCount;
  const count=typeof rawCount==='number'&&Number.isSafeInteger(rawCount)&&rawCount>=0?rawCount:typeof rawCount==='string'&&/^(0|[1-9]\d*)$/.test(rawCount)&&Number.isSafeInteger(Number(rawCount))?Number(rawCount):null;
  if(count===null)reasons.push('invalid_total_count');
  if(count!==null&&count!==rows.length)reasons.push('total_count_does_not_match_received_rows');
  return {accepted:reasons.length===0,reportedCount:count,rows,reasons,emptyDoesNotMeanSafe:true};
}
function decimal(v:string){if(!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()))return null;const n=Number(v);return Number.isFinite(n)?n:null;}
function strictUtcMillis(value:unknown){
  if(typeof value!=='string')return NaN;
  const m=value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,7}))?(?:Z|\+00:00)$/);
  if(!m)return NaN;
  const [y,mo,d,h,mi,s]=m.slice(1,7).map(Number),date=new Date(Date.UTC(y,mo-1,d,h,mi,s));
  if(y<1900||y>2200||date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d||date.getUTCHours()!==h||date.getUTCMinutes()!==mi||date.getUTCSeconds()!==s)return NaN;
  return date.getTime()+Number((m[7]??'').padEnd(3,'0').slice(0,3));
}
export function reviewItsLiveRecord(value:unknown,roads:MetricRoad[],project:(p:[number,number])=>[number,number],receivedAtUtc:string,payloadAccepted=true,radiusM=200){
  if(!Number.isFinite(radiusM)||radiusM<=0||radiusM>1000)throw Error('INVALID_LIVE_REVIEW_RADIUS');
  const receiptMs=strictUtcMillis(receivedAtUtc);
  const base={status:'held' as const,savedRealtimeSnapshot:true,currentClosureVerified:false,actualReleaseVerified:false,controlExtentVerified:false,directionSemanticsVerified:false,pedestrianAccessVerified:false,navigationAuthorized:false,connectorGeometry:null};
  const reasons=['source_link_is_not_full_control_extent','source_direction_not_mapped_to_network_from_to','source_end_is_not_independent_actual_release','start_time_and_http_date_are_not_provider_update_time'];
  if(!payloadAccepted)reasons.push('payload_not_accepted');
  if(!Number.isFinite(receiptMs))reasons.push('invalid_receipt_timestamp');
  if(!object(value)||ITS_LIVE_FIELDS.some(k=>!has(value,k)||typeof value[k]!=='string'))return{...base,linkReferenceStatus:'invalid-record',referenceCorroborated:false,reasons:[...reasons,'missing_or_non_string_provider_fields']};
  const r=value as LiveRecord,start=parseItsApiTime(r.startDate),end=parseItsApiTime(r.endDate),endBeforeStart=start.status==='valid'&&end.status==='valid'&&end.utc!<start.utc!;
  const startAfterReceipt=start.status==='valid'&&Number.isFinite(receiptMs)&&Date.parse(start.utc!)>receiptMs+5000;
  if(start.status!=='valid')reasons.push('start_time_missing_or_invalid');
  if(startAfterReceipt)reasons.push('source_start_after_receipt');
  if(end.status==='invalid')reasons.push('end_time_invalid');
  if(end.status==='missing')reasons.push('missing_end_is_not_proof_of_still_active');
  if(endBeforeStart)reasons.push('end_before_start');
  if(!r.roadDrcType.trim())reasons.push('source_direction_missing');
  if(!r.lanesBlockType.trim())reasons.push('source_control_type_missing');
  const lng=decimal(r.coordX),lat=decimal(r.coordY);let point:MetricXY|null=null;
  if(lng!==null&&lat!==null&&lng>=124&&lng<=132&&lat>=32&&lat<=39){try{const p=project([lng,lat]);if(p.length===2&&p.every(Number.isFinite))point=p;}catch{}}
  if(!point)reasons.push('coordinate_invalid_or_projection_failed');
  const common={...base,sourceId:r.linkId,sourceDirectionText:r.roadDrcType,sourceDirectionAvailable:!!r.roadDrcType.trim(),sourceLaneTextAvailable:!!r.lanesBlocked.trim(),sourceControlTypeAvailable:!!r.lanesBlockType.trim(),controlTextCandidate:/통제|차단|폐쇄/.test(r.message)||!!r.lanesBlocked.trim(),releaseTextCandidate:/해제|정상소통|종료/.test(r.message),start,end,endBeforeStart,startAfterReceipt,point,coordinateInterpretation:'Provider geographic lon/lat interpreted as EPSG:4326 for comparison with original PRJ; datum not independently confirmed',coordinateCrsProviderConfirmed:false};
  const held=(status:string,reason:string)=>({...common,linkReferenceStatus:status,referenceCorroborated:false,reasons:[...reasons,reason]});
  if(!r.linkId)return held('missing-id','source_link_id_missing');
  if(!/^\d{10}$/.test(r.linkId))return held('invalid-id','source_link_id_not_one_exact_ten_digit_string');
  const matches=roads.filter(road=>road.id===r.linkId);
  if(!matches.length)return held('id-not-found','source_id_not_in_this_official_release');
  if(matches.length!==1)return held('ambiguous-id','duplicate_official_link_id');
  const road=matches[0];let distanceM:number|null=null;
  try{if(point)distanceM=nearestOnParts(point,road.parts).distanceM;else nearestOnParts([0,0],road.parts);}catch{return held('invalid-geometry','invalid_original_road_geometry');}
  const topologyConsistent=road.topology?.nodeReferencesPresent===true&&road.topology?.endpointsWithin2m===true,pointWithinAnalystRadius=distanceM!==null&&distanceM<=radiusM;
  if(!topologyConsistent)reasons.push('road_from_to_node_reference_inconsistent');
  if(distanceM!==null&&!pointWithinAnalystRadius)reasons.push('point_far_from_literal_id_road');
  const exactRoadName=!!normalizeRoadName(r.roadName)&&normalizeRoadName(r.roadName)===normalizeRoadName(road.name);
  if(!exactRoadName)reasons.push('road_name_not_exact_no_alias_assumed');
  return {...common,linkReferenceStatus:'literal-id-match',literalLinkIdMatched:true,networkLinkId:road.id,networkFromNode:road.from,networkToNode:road.to,networkLineOrderConsistent:topologyConsistent,pointToReferencedLineDistanceM:distanceM,pointWithinAnalystRadius,topologyConsistent,exactRoadName,referenceCorroborated:payloadAccepted&&Number.isFinite(receiptMs)&&pointWithinAnalystRadius&&topologyConsistent&&start.status==='valid'&&end.status!=='invalid'&&!endBeforeStart&&!startAfterReceipt,reasons};
}
