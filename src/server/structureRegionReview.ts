import {createHash} from 'node:crypto';
import reviews from '../data/structureRegionReviews.json';
import {resolveFacilityRegion} from './facilityRegionResolver';

export function structureFingerprint(raw:Record<string,unknown>){
 return createHash('sha256').update(JSON.stringify(Object.entries(raw).filter(([k])=>!['sourceRow','currentOpening','liveOperatingState','routeSafetyVerified','coordinateFormatValid'].includes(k)).sort(([a],[b])=>a.localeCompare(b)))).digest('hex');
}

// Deliberately not a fuzzy shared address resolver. A reviewed source snapshot,
// row and complete field fingerprint must ALL match; otherwise review is required again.
export function reviewedStructureRegion(kind:string,raw:Record<string,unknown>,source:{sha256:string;row:number},asOf:string){
 const review=reviews.entries.find(e=>e.kind===kind&&e.sourceSha256===source.sha256&&e.sourceRow===source.row);
 if(!review||review.reviewedAt>asOf||structureFingerprint(raw)!==review.sourceFingerprint||raw[review.correction.field]!==review.correction.original)return null;
 const derived={...raw,[review.correction.field]:review.correction.derived};
 const str=(v:unknown)=>typeof v==='string'?v.trim():'';
 const province=str(derived['시도명']),district=str(derived['시군구명']);
 const road=str(derived['소재지도로명주소']),lot=str(derived['소재지지번주소']);
 const region=resolveFacilityRegion({province,address:[province,district].filter(Boolean).join(' ')||road||lot,roadAddress:road,lotAddress:lot},asOf);
 if(region.status!=='matched'||region.level!=='district'||region.officialCode!==review.targetCode)return null;
 return {region,review};
}
