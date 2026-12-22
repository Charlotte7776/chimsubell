type Point={lat:number;lng:number};
type Authority='agency_record'|'verified_onsite'|'designation_list'|'news'|'unknown';
type Source={url:string;sha256:string;authority:Authority;licenseAllowsUse:boolean;synthetic:boolean};
function validTime(s:unknown){
 if(typeof s!=='string')return false;
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/.exec(s);if(!m)return false;
 const t=Date.parse(s),zone=m[2],offset=zone==='Z'?0:(zone[0]==='-'?-1:1)*(Number(zone.slice(1,3))*60+Number(zone.slice(4,6)));
 return Number.isFinite(t)&&Math.abs(offset)<=840&&new Date(t+offset*60000).toISOString().slice(0,19)===m[1];
}
const point=(p:Point|undefined)=>!!p&&typeof p.lat==='number'&&typeof p.lng==='number'&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&p.lat>=32&&p.lat<=40&&p.lng>=124&&p.lng<=132;
function sourceHolds(source:Source){
 const holds:string[]=[];try{const u=new URL(source.url);if(u.protocol!=='https:'||u.username||u.password||[...u.searchParams.keys()].some(k=>/key|token|secret|auth|password/i.test(k)))holds.push('invalid_public_source_url');}catch{holds.push('invalid_public_source_url');}
 if(!/^[a-f0-9]{64}$/.test(source.sha256))holds.push('source_hash_missing');
 if(!source.licenseAllowsUse)holds.push('usage_permission_unconfirmed');
 if(!['agency_record','verified_onsite'].includes(source.authority))holds.push('not_operational_evidence');
 return holds;
}
export type ShelterOperationalInput={shelterId:string;checkedAt:string;expiresAt:string;operation:'open'|'closed'|'unknown';access:'accessible'|'blocked'|'unknown';remainingPlaces:number|null;entrance?:Point;source:Source};
export function reviewShelterOperationalInput(input:ShelterOperationalInput,knownShelterIds:ReadonlySet<string>,now=Date.now()){
 const holds=sourceHolds(input.source);const start=Date.parse(input.checkedAt),end=Date.parse(input.expiresAt);
 if(!knownShelterIds.has(input.shelterId))holds.push('exact_official_facility_id_missing');
 if(!validTime(input.checkedAt)||!validTime(input.expiresAt)||start>now||end<=start||end-start>86400000||end<=now)holds.push('operational_time_invalid_or_expired');
 if(!['open','closed','unknown'].includes(input.operation)||!['accessible','blocked','unknown'].includes(input.access))holds.push('invalid_operational_state');
 if(input.remainingPlaces!==null&&(!Number.isSafeInteger(input.remainingPlaces)||input.remainingPlaces<0||input.operation!=='open'))holds.push('invalid_remaining_places');
 if(input.entrance&&!point(input.entrance))holds.push('invalid_entrance');
 return {acceptedForLocalReview:holds.length===0,productionUseAllowed:false,holds,synthetic:input.source.synthetic,facilityId:input.shelterId,checkedAt:input.checkedAt,expiresAt:input.expiresAt,remainingPlaces:input.remainingPlaces,entranceProvided:!!input.entrance,accessVerified:input.access!=='unknown',sourceSha256:input.source.sha256};
}
export type RoadControlInput={controlId:string;startedAt:string;endedAt:string|null;availableAt:string;reason:'flood_confirmed'|'precautionary'|'construction'|'landslide'|'other';segment:Point[];source:Source};
export function reviewRoadControlInput(input:RoadControlInput,now=Date.now()){
 const holds=sourceHolds(input.source);const start=Date.parse(input.startedAt),end=input.endedAt===null?null:Date.parse(input.endedAt),available=Date.parse(input.availableAt);
 if(typeof input.controlId!=='string'||!input.controlId.trim())holds.push('control_identifier_missing');
 if(!validTime(input.startedAt)||!validTime(input.availableAt)||start>now||available>now||available<start||input.endedAt!==null&&(!validTime(input.endedAt)||end!<start||end!>now))holds.push('control_time_invalid');
 if(!Array.isArray(input.segment)||input.segment.length<2||input.segment.length>10000||!input.segment.every(point))holds.push('control_segment_missing_or_invalid');
 if(!['flood_confirmed','precautionary','construction','landslide','other'].includes(input.reason))holds.push('control_reason_unknown');
 return {acceptedForLocalReview:holds.length===0,productionUseAllowed:false,holds,synthetic:input.source.synthetic,controlId:input.controlId,sourceSha256:input.source.sha256,ongoingAtSource:input.endedAt===null,controlIntervalComplete:input.endedAt!==null,floodOccurrenceLabelAllowed:false,nonFloodLabelAllowed:false,eventOnsetInferredFromControl:false};
}
