import {resolveFacilityRegion,facilityRegionSource} from './facilityRegionResolver';
import {structureFingerprint} from './structureRegionReview';
const text=(v:unknown)=>typeof v==='string'?v.trim().replace(/\s+/g,' '):'';

// Parse each independently supplied scope; never choose management area as location.
// This is evidence for a reviewer, not a new operational region override.
export function reviewStructureConflict(raw:Record<string,unknown>,source:{sha256:string;row:number},asOf:string){
 if(!/^[a-f0-9]{64}$/.test(source.sha256)||!Number.isInteger(source.row)||source.row<1)throw Error('Invalid source provenance');
 const resolve=(address:string)=>address?resolveFacilityRegion({province:'',address},asOf):null;
 const declared=resolve([text(raw['시도명']),text(raw['시군구명'])].filter(Boolean).join(' '));
 const road=resolve(text(raw['소재지도로명주소']));
 const lot=resolve(text(raw['소재지지번주소']));
 const scopes=[declared,road,lot].filter(r=>r?.status==='matched'&&r.level==='district');
 const codes=[...new Set(scopes.map(r=>r!.officialCode!))];
 return {sourceSha256:source.sha256,sourceRow:source.row,sourceFingerprint:structureFingerprint(raw),officialCodeSource:facilityRegionSource,
  declaredRegionReference:declared,roadAddressRegionReference:road,lotAddressRegionReference:lot,
  distinctDistrictCodes:codes,conflict:codes.length>1,decision:'held_pending_independent_location_evidence' as const,
  selectedOperationalRegion:null,managementRegionIsLocation:false,coordinateBoundaryVerified:false,
  currentOpening:'unknown' as const,remainingCapacity:null,riskScoreUseAllowed:false,routeSafetyVerified:false};
}
