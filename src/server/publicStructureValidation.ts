import registry from '../data/officialFacilityRegions.json';
import {canonicalProvince} from '../domain/nationalRegions';
import {resolveFacilityRegion} from './facilityRegionResolver';
import {reviewedStructureRegion,structureFingerprint} from './structureRegionReview';

export type StructureKind='drainage_pump'|'pedestrian_overpass';
type Raw=Record<string,unknown>;
const text=(v:unknown)=>typeof v==='string'?v.trim():'';
const present=(v:unknown)=>v!==undefined&&v!==null&&String(v).trim()!=='';
const provinceSet=new Set(registry.items.filter(r=>!r.name.includes(' ')).map(r=>canonicalProvince(r.name)));
export function strictNumber(v:unknown):number|null{
 if(typeof v==='number')return Number.isFinite(v)?v:null;
 if(typeof v!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()))return null;
 const n=Number(v.trim());return Number.isFinite(n)?n:null;
}
export function validDay(v:unknown):boolean{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
export function validatePublicStructure(kind:StructureKind,raw:Raw,source:{url:string;sha256:string;row:number},asOf='2026-10-22'){
 const holds:string[]=[],warnings:string[]=[];
 const province=text(raw['시도명']),district=text(raw['시군구명']);
 const road=text(raw['소재지도로명주소']),lot=text(raw['소재지지번주소']);
 if(!validDay(asOf))throw Error('Invalid audit day');
 if(!Number.isInteger(source.row)||source.row<1||!/^https:\/\//.test(source.url)||!/^[a-f0-9]{64}$/.test(source.sha256))throw Error('Invalid source provenance');
 const name=text(raw[kind==='drainage_pump'?'시설명':'육교명']);if(!name)holds.push('missing_facility_name');
 // These seven-digit organization identifiers are not legal-dong or city/county codes.
 const providerCodeIgnored=present(raw['제공기관코드']);
 const input={province,address:[province,district].filter(Boolean).join(' ')||road||lot,roadAddress:road,lotAddress:lot};
 let region=resolveFacilityRegion(input,asOf);
 const originalRegionResolution=region;
 const reviewed=reviewedStructureRegion(kind,raw,source,asOf);
 if(reviewed){region=reviewed.region;warnings.push('source_pinned_region_review_applied');}
 if(province&&!provinceSet.has(canonicalProvince(province)))holds.push('unrecognized_declared_province');
 if(district&&!registry.items.some(r=>{const [p,...d]=r.name.split(' ');return canonicalProvince(p)===canonicalProvince(province)&&d.join('').replace(/\s/g,'')===district.replace(/\s/g,'');}))holds.push('unrecognized_declared_district');
 if(region.status==='unresolved')holds.push('region_'+region.reason);
 const singleLevelMunicipality=region.status==='matched'&&region.officialCode==='3611000000'&&region.officialName==='세종특별자치시';
 if(region.status==='matched'&&region.level==='province'&&!singleLevelMunicipality)warnings.push('district_unconfirmed');
 const lat=strictNumber(raw['위도']),lng=strictNumber(raw['경도']);
 if(lat===null||lng===null||lat<32||lat>40||lng<124||lng>132)holds.push('invalid_or_missing_coordinate');
 // A date of download, installation year, or inspection date is not the source record's reference date.
 const referenceDate=text(raw['데이터기준일자']);
 if(!validDay(referenceDate))holds.push('invalid_or_missing_reference_date');
 else if(referenceDate>asOf)holds.push('future_reference_date');
 const inspectionDate=text(raw['최종안전점검일자']);
 if(inspectionDate&&(!validDay(inspectionDate)||inspectionDate>asOf))warnings.push('invalid_or_future_inspection_date');
 if(validDay(referenceDate)&&inspectionDate&&validDay(inspectionDate)&&inspectionDate>referenceDate)warnings.push('inspection_after_reference_date');
 if(kind==='pedestrian_overpass'&&raw['장애인편의시설설치여부']==='Y')warnings.push('accessibility_installation_is_not_current_access_verification');
 const dimensions:Record<string,number|null>={};
 for(const field of kind==='pedestrian_overpass'?['육교연장','육교높이','육교폭']:[]){
  const n=strictNumber(raw[field]);dimensions[field]=n;
  if(present(raw[field])&&(n===null||n<=0))warnings.push('invalid_dimension_'+field);
 }
 const id=source.sha256.slice(0,16)+':'+source.row;
 const digest=structureFingerprint(raw);
 return {id,kind,name,sourceUrl:source.url,sourceSha256:source.sha256,sourceRow:source.row,sourceReferenceDate:referenceDate||null,
  sourceFields:raw,regionResolution:region,originalRegionResolution,regionReview:reviewed?.review??null,districtApplicability:singleLevelMunicipality?'single_level_official_municipality':region.level==='district'?'matched':'unconfirmed',providerAgencyCodeUsedAsRegionCode:false,providerAgencyCodeIgnored:providerCodeIgnored,
  coordinate:{lat,lng,formatValid:!holds.includes('invalid_or_missing_coordinate'),administrativeBoundaryVerified:false},
  referenceDateAgeDays:validDay(referenceDate)?Math.round((Date.parse(asOf)-Date.parse(referenceDate))/86400000):null,
  currentOpening:'unknown' as const,liveOperatingState:'unknown' as const,remainingCapacity:null,
  routeSafetyVerified:false,riskScoreUseAllowed:false,spatialBoundaryVerified:false,dimensions,
  synthetic:false,evaluationEligible:false,exactRecordFingerprint:digest,duplicateOf:null as string|null,
  stagingStatus:holds.length?'held':'reference_only',holds:[...new Set(holds)],warnings:[...new Set(warnings)]};
}
