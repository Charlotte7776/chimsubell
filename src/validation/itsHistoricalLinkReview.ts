// Offline historical evidence only. A source LINK_ID is a literal reference,
// not proof of full closure extent, actual release or current walking access.
import {nearestOnParts,normalizeRoadName,type MetricRoad,type MetricXY} from './pointRoadReview';
export const ITS_FILE_COLUMNS=['돌발일시','관리기관','도로타입','도로번호','도로명','방향','돌발구분','돌발상세구분','돌발내용','X','Y','링크아이디','돌발종료일시'] as const;
export function parseItsTime(value:unknown){
 if(typeof value!=='string'||!value.trim()||value.trim()==='-')return {status:'missing' as const,utc:null,sourceText:typeof value==='string'?value:null};
 const text=value.trim(),m=text.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
 if(!m)return {status:'invalid' as const,utc:null,sourceText:value};const [,ys,mos,ds,hs,mis,ss]=m,[y,mo,d,h,mi,s]=[ys,mos,ds,hs,mis,ss].map(Number),date=new Date(Date.UTC(y,mo-1,d,h,mi,s));
 if(y<1900||y>2200||date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d||date.getUTCHours()!==h||date.getUTCMinutes()!==mi||date.getUTCSeconds()!==s)return {status:'invalid' as const,utc:null,sourceText:value};
 return {status:'valid' as const,utc:new Date(date.getTime()-9*3600000).toISOString(),sourceText:value,timeZoneInterpretation:'Asia/Seoul for local historical review; not explicitly stated in CSV',timeZoneProviderConfirmed:false};
}
function number(value:unknown){if(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()))return null;const n=Number(value);return Number.isFinite(n)?n:null;}
export function reviewItsHistory(values:unknown[],roads:MetricRoad[],project:(p:[number,number])=>[number,number],radiusM=200){
 if(!Number.isFinite(radiusM)||radiusM<=0||radiusM>1000)throw Error('INVALID_HISTORY_REVIEW_RADIUS');
 const base={status:'held' as const,historical:true,currentClosureVerified:false,actualReleaseVerified:false,controlExtentVerified:false,directionSemanticsVerified:false,pedestrianAccessVerified:false,navigationAuthorized:false,connectorGeometry:null};
 if(!Array.isArray(values)||values.length!==ITS_FILE_COLUMNS.length||values.some(v=>typeof v!=='string'))return {...base,sourceId:null,linkReferenceStatus:'invalid-row',reasons:['csv_column_count_or_type_mismatch']};
 const v=values as string[],sourceId=v[11].trim(),directionText=v[5],start=parseItsTime(v[0]),end=parseItsTime(v[12]),reasons=['historical_daily_file_not_current_status','source_link_is_not_full_control_extent','direction_text_not_verified_against_network_direction','source_end_time_not_independent_release_confirmation'];
 if(start.status!=='valid')reasons.push('start_time_missing_or_invalid');if(end.status==='missing')reasons.push('missing_end_time_is_not_proof_of_still_active');if(end.status==='invalid')reasons.push('invalid_end_time');
 const endBeforeStart=start.status==='valid'&&end.status==='valid'&&end.utc!<start.utc!;if(endBeforeStart)reasons.push('end_time_before_start');
 const hasDirection=!!directionText.trim()&&directionText.trim()!=='-';if(!hasDirection)reasons.push('source_direction_missing');
 const lng=number(v[9]),lat=number(v[10]);let point:MetricXY|null=null;
 if(lng!==null&&lat!==null&&lng>=124&&lng<=132&&lat>=32&&lat<=39){try{const p=project([lng,lat]);if(p.length===2&&p.every(Number.isFinite))point=p;}catch{}}if(!point)reasons.push('coordinate_invalid_or_projection_failed');
 const common={...base,sourceId,directionText,sourceDirectionAvailable:hasDirection,start,end,endBeforeStart,point,coordinateInterpretation:'CSV X/Y interpreted as geographic lon/lat consistent with public API field descriptions and numeric range; CSV has no embedded CRS',coordinateCrsProviderConfirmed:false};
 if(!sourceId){reasons.push('source_link_id_missing');return {...common,linkReferenceStatus:'missing-id',reasons};}
 if(!/^\d{10}$/.test(sourceId)){reasons.push('source_link_id_not_one_exact_ten_digit_string');return {...common,linkReferenceStatus:'invalid-id',reasons};}
 const matches=roads.filter(r=>r.id===sourceId);if(!matches.length){reasons.push('source_id_not_in_this_official_road_release');return {...common,linkReferenceStatus:'id-not-found',reasons};}if(matches.length!==1){reasons.push('duplicate_source_road_id');return {...common,linkReferenceStatus:'ambiguous-id',reasons};}
 const r=matches[0];let distanceM:number|null=null;try{if(point)distanceM=nearestOnParts(point,r.parts).distanceM;else nearestOnParts([0,0],r.parts);}catch{reasons.push('invalid_original_road_geometry');return {...common,linkReferenceStatus:'invalid-geometry',reasons};}
 const topologyConsistent=r.topology?.nodeReferencesPresent===true&&r.topology?.endpointsWithin2m===true,withinRadius=distanceM!==null&&distanceM<=radiusM;if(!topologyConsistent)reasons.push('road_node_or_endpoint_reference_inconsistent');if(distanceM!==null&&!withinRadius)reasons.push('point_far_from_id_referenced_road');
 const exactRoadName=!!normalizeRoadName(v[4])&&normalizeRoadName(v[4])===normalizeRoadName(r.name);if(!exactRoadName)reasons.push('road_name_not_exactly_equal_no_alias_assumed');
 return {...common,linkReferenceStatus:'literal-id-match',literalLinkIdMatched:true,networkLinkId:r.id,networkFromNode:r.from,networkToNode:r.to,sourceRoadName:v[4],networkRoadName:r.name,exactRoadName,pointToReferencedLineDistanceM:distanceM,pointWithinAnalystRadius:withinRadius,topologyConsistent,historicalReferenceCorroborated:withinRadius&&topologyConsistent&&start.status==='valid'&&end.status!=='invalid'&&!endBeforeStart,reasons};
}
