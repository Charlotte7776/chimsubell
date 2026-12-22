/** Local-only contract preparation. NOT wired into production server routes.
 * Platform approval alone never enables direct-provider access.
 */
export type MobilityService='walking'|'traffic'|'nearby_poi';
export type MobilityAccess={approved:boolean;endpointVerified:boolean;authenticationVerified:boolean;quotaVerified:boolean;termsVerified:boolean;schemaVerified:boolean;dailyRemaining:number|null;maxRetentionMs:number|null;mode:'platform'|'direct_tmap';endpoint?:string};
export const mobilityEndpoints={walking:'https://apis.openapi.sk.com/tmap/routes/pedestrian',traffic:'https://apis.openapi.sk.com/tmap/traffic',nearby_poi:'https://apis.openapi.sk.com/tmap/pois/search/around'} as const;
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
const point=(v:any)=>v&&finite(v.lat)&&finite(v.lng)&&v.lat>=32&&v.lat<=40&&v.lng>=124&&v.lng<=132;
export function mobilityReadiness(access:MobilityAccess){
 const missing:string[]=[];
 for(const key of ['approved','endpointVerified','authenticationVerified','quotaVerified','termsVerified','schemaVerified'] as const)if(access[key]!==true)missing.push(key);
 if(!Number.isSafeInteger(access.dailyRemaining)||access.dailyRemaining!<=0)missing.push('remaining_quota');
 if(!Number.isSafeInteger(access.maxRetentionMs)||access.maxRetentionMs!<=0||access.maxRetentionMs!>=86400000)missing.push('retention_policy');
 if(access.mode!=='direct_tmap')missing.push('platform_contract_not_implemented');
 return {enabled:missing.length===0,missing};
}
export type MobilityInput={origin?:{lat:number;lng:number};destination?:{lat:number;lng:number};bounds?:{south:number;west:number;north:number;east:number};category?:string;radiusKm?:number;walkingPreference?:'recommended'|'large_roads'|'exclude_stairs'};
export function prepareMobilityRequest(service:MobilityService,input:MobilityInput,access:MobilityAccess,key:string){
 if(!mobilityReadiness(access).enabled)throw Error('MOBILITY_ACCESS_UNVERIFIED');
 if(!Object.hasOwn(mobilityEndpoints,service)||access.endpoint!==mobilityEndpoints[service])throw Error('MOBILITY_ENDPOINT_UNVERIFIED');
 if(typeof key!=='string'||!key.trim()||key.length>2048||/[\r\n]/.test(key))throw Error('MOBILITY_AUTH_UNVERIFIED');
 const url=new URL(mobilityEndpoints[service]);url.searchParams.set('version','1');
 const headers:Record<string,string>={Accept:'application/json',appKey:key};
 const base={url,headers,redirect:'error' as const,cache:'no-store' as const};
 if(service==='walking'){
  if(!point(input.origin)||!point(input.destination))throw Error('MOBILITY_INVALID_POINT');
  headers['Content-Type']='application/json';
  const choices={recommended:'0',large_roads:'4',exclude_stairs:'30'};const preference=input.walkingPreference??'recommended';if(!Object.hasOwn(choices,preference))throw Error('MOBILITY_INVALID_WALKING_OPTION');
  return {...base,method:'POST',body:JSON.stringify({startX:input.origin!.lng,startY:input.origin!.lat,endX:input.destination!.lng,endY:input.destination!.lat,startName:encodeURIComponent('출발지'),endName:encodeURIComponent('목적지'),reqCoordType:'WGS84GEO',resCoordType:'WGS84GEO',searchOption:choices[preference]})};
 }
 if(service==='traffic'){
  const b=input.bounds;
  if(!b||![b.south,b.west,b.north,b.east].every(finite)||!point({lat:b.south,lng:b.west})||!point({lat:b.north,lng:b.east})||b.south>=b.north||b.west>=b.east||b.north-b.south>0.2||b.east-b.west>0.2)throw Error('MOBILITY_INVALID_BOUNDS');
  Object.entries({minLat:b.south,minLon:b.west,maxLat:b.north,maxLon:b.east,zoomLevel:15,trafficType:'ACC',reqCoordType:'WGS84GEO',resCoordType:'WGS84GEO'}).forEach(([k,v])=>url.searchParams.set(k,String(v)));
 }else{
  if(!point(input.origin)||typeof input.category!=='string'||!/^\d{2,6}$/.test(input.category)||!finite(input.radiusKm)||input.radiusKm!<=0||input.radiusKm!>5)throw Error('MOBILITY_INVALID_POI_QUERY');
  Object.entries({centerLat:input.origin!.lat,centerLon:input.origin!.lng,categories:input.category,radius:input.radiusKm,page:1,count:20,reqCoordType:'WGS84GEO',resCoordType:'WGS84GEO'}).forEach(([k,v])=>url.searchParams.set(k,String(v)));
 }
 return {...base,method:'GET',body:undefined};
}
export type MobilityReceipt={service:MobilityService;state:'unlinked'|'error'|'empty'|'received';code:string;fetchedAt?:string;sourceUpdatedAt?:string;count?:number;scope:string;synthetic:boolean};
function receiptTime(value:unknown){
 if(typeof value!=='string')return NaN;
 const match=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/.exec(value);
 if(!match)return NaN;
 const time=Date.parse(value),zone=match[2];
 const offset=zone==='Z'?0:(zone[0]==='-'?-1:1)*(Number(zone.slice(1,3))*60+Number(zone.slice(4,6)));
 return Number.isFinite(time)&&Math.abs(offset)<=840&&new Date(time+offset*60000).toISOString().slice(0,19)===match[1]?time:NaN;
}
export function mobilityReceipt(value:MobilityReceipt,now=Date.now(),maxAgeMs=120000){
 const at=receiptTime(value.fetchedAt),source=receiptTime(value.sourceUpdatedAt);
 if(!value.scope?.trim()||!['walking','traffic','nearby_poi'].includes(value.service))throw Error('MOBILITY_INVALID_RECEIPT');
 if(value.state==='unlinked'||value.state==='error')return {state:value.state,count:null,safetyConfirmed:false,coverageVerified:false,message:'민간 자료 미연계·수신 실패. 자료 없음이나 안전을 뜻하지 않습니다.'};
 if(!finite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>=86400000||!Number.isFinite(at)||at>now||now-at>=maxAgeMs)return {state:'stale',count:null,safetyConfirmed:false,coverageVerified:false,message:'수신자료가 오래됐거나 시각을 확인할 수 없습니다.'};
 if(value.sourceUpdatedAt&&(!Number.isFinite(source)||source>now||now-source>=maxAgeMs))return {state:'stale',count:null,safetyConfirmed:false,coverageVerified:false,message:'제공기관 자료시각이 오래됐거나 불명확합니다.'};
 if(!Number.isSafeInteger(value.count)||value.count!<0||value.state==='empty'&&value.count!==0||value.state==='received'&&value.count===0)throw Error('MOBILITY_INVALID_COUNT');
 return {state:value.state,count:value.count,safetyConfirmed:false,coverageVerified:false,sourceTimeVerified:!!value.sourceUpdatedAt,synthetic:value.synthetic,message:value.count===0?'해당 조회 범위의 결과 0건입니다. 전국 부재·통제 해제·안전을 뜻하지 않습니다.':'조회 범위의 참고자료입니다. 실제 침수·개방·접근 안전은 별도 확인해야 합니다.'};
}

// No default key lookup, network fetch or production route exists here. A future
// activation must supply a verified per-account contract and source schema.
export const defaultMobilityAccess:MobilityAccess={approved:true,endpointVerified:false,authenticationVerified:false,quotaVerified:false,termsVerified:false,schemaVerified:false,dailyRemaining:null,maxRetentionMs:null,mode:'platform'};
