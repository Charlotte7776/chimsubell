import {resolveFacilityRegion} from '../server/facilityRegionResolver';

export type AccessibilitySourceRow = {
 sourceRow:number;sourceSequence:string;district:string;name:string;detailBuilding:string;address:string;
 seismicDesign:string;entranceAccessibility:string;accessibleToilet:string;otherAmenities:string;note:string;
};
export type AccessibilityTarget = {
 id:string;name:string;address:string;province:string;district?:string;regionCode?:string;roadAddress?:string;lotAddress?:string;
};
export const normalizeIdentityText=(value:string)=>value.normalize('NFC').replace(/\s+/gu,'').trim();
// Formatting-only changes. Do not remove building/floor qualifiers, change house numbers,
// substitute old/new wards, expand facility aliases, geocode or use nearest coordinates.
export function normalizeAccessibilityAddress(value:string) {
 return normalizeIdentityText(value.trim().replace(/^인천(?=\s)/u,'인천광역시'));
}
export function explicitParcelAddress(value:string):string|null {
 const input=value.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/^인천(?=\s)/u,'인천광역시');
 return /^인천광역시\s+\S+(?:군|구)\s+(?:\S+(?:읍|면)\s+)?[가-힣0-9]+(?:동|리|가)\s+(?:산\s*)?\d+(?:-\d+)?$/u.test(input)?normalizeAccessibilityAddress(input):null;
}
export function explicitRoadAddress(value:string):string|null {
 const input=value.normalize('NFC').trim().replace(/\s+/gu,' ').replace(/^인천(?=\s)/u,'인천광역시');
 // Only a complete road/house-number token. A parenthetical legal locality may
 // delimit an explicitly written road address from a trailing lot-number suffix.
 // Building/floor qualifiers and concatenated numeric house+lot values are never split.
 const match=input.match(/^(인천광역시\s+\S+(?:군|구)\s+[^()]+(?:대로|로|길)\s+\d+(?:-\d+)?)(?:\s*\(([가-힣0-9]+(?:동|가|리))\)\s*([\d\s-]*))?$/u);
 return match?normalizeAccessibilityAddress(match[1]):null;
}
export function targetAccessibilityAddresses(item:AccessibilityTarget):string[] {
 // Field labels in the cached provider file are imperfect. Examine literal text,
 // not the label: a lot address is never converted into a road address.
 return [...new Set([item.roadAddress,item.address,item.lotAddress].filter((s):s is string=>typeof s==='string'&&!!s.trim()).map(explicitRoadAddress).filter((s):s is string=>s!==null))];
}
function explicitLocality(value:string):string|null {
 if(!explicitRoadAddress(value))return null;
 return value.match(/\(([가-힣0-9]+(?:동|가|리))\)/u)?.[1]??null;
}
export type AccessibilityJoinDecision={sourceRow:number;sourceSequence:string;status:'matched'|'held';targetId?:string;candidateIds:string[];reason:string;nameOnlyCandidateCount:number;addressOnlyCandidateCount:number};
export function reconcileShelterAccessibility(rows:AccessibilitySourceRow[],targets:AccessibilityTarget[],asOf='2026-10-25'):AccessibilityJoinDecision[] {
 const ids=new Set<string>();
 for(const t of targets){if(!t.id||ids.has(t.id))throw Error('ACCESSIBILITY_DUPLICATE_TARGET_ID');ids.add(t.id);}
 const sourceIds=new Set<number>();
 for(const r of rows){if(!Number.isSafeInteger(r.sourceRow)||sourceIds.has(r.sourceRow))throw Error('ACCESSIBILITY_DUPLICATE_SOURCE_ROW');sourceIds.add(r.sourceRow);}
 const key=(name:string,address:string)=>JSON.stringify([normalizeIdentityText(name),address]);
 const exact=new Map<string,AccessibilityTarget[]>(),literal=new Map<string,AccessibilityTarget[]>(),names=new Map<string,Set<string>>(),addresses=new Map<string,Set<string>>();
 for(const target of targets){
  const name=normalizeIdentityText(target.name);const named=names.get(name)??new Set<string>();named.add(target.id);names.set(name,named);
  for(const raw of [...new Set([target.address,target.roadAddress??'',target.lotAddress??''])]){
   if(!normalizeAccessibilityAddress(raw).startsWith('인천광역시')||!/[0-9]/.test(raw))continue;
   const k=key(target.name,normalizeAccessibilityAddress(raw));const found=literal.get(k)??[];if(!found.some(t=>t.id===target.id))found.push(target);literal.set(k,found);
  }
  for(const address of targetAccessibilityAddresses(target)){
   const k=key(target.name,address);const found=exact.get(k)??[];found.push(target);exact.set(k,found);
   const located=addresses.get(address)??new Set<string>();located.add(target.id);addresses.set(address,located);
  }
 }
 const decisions=rows.map(row=>{
  const address=explicitRoadAddress(row.address)??'',name=normalizeIdentityText(row.name);
  const fullOriginalAddress=normalizeAccessibilityAddress(row.address);
  const rawCandidates=literal.get(key(row.name,fullOriginalAddress))??[];
  const fullOriginalEligible=!!explicitParcelAddress(row.address)&&fullOriginalAddress.startsWith(normalizeIdentityText('인천광역시'+row.district));
  const usingFullOriginal=!address&&fullOriginalEligible&&rawCandidates.length>0;
  const candidates=usingFullOriginal?rawCandidates:exact.get(key(row.name,address))??[];
  const decision:AccessibilityJoinDecision={sourceRow:row.sourceRow,sourceSequence:row.sourceSequence,status:'held',candidateIds:candidates.map(t=>t.id),reason:'no_exact_name_and_full_address',nameOnlyCandidateCount:names.get(name)?.size??0,addressOnlyCandidateCount:addresses.get(address)?.size??0};
  if(!name||!row.detailBuilding.trim()||!usingFullOriginal&&(!address.startsWith(normalizeIdentityText('인천광역시'+row.district))||!/[0-9]/.test(address))){decision.reason='source_identity_or_district_incomplete';return decision;}
  if(candidates.length!==1){if(candidates.length>1)decision.reason='multiple_target_records';return decision;}
  const target=candidates[0],region=resolveFacilityRegion(target,asOf);
  if(!usingFullOriginal&&targetAccessibilityAddresses(target).length!==1||usingFullOriginal&&targetAccessibilityAddresses(target).length>1){decision.reason='conflicting_target_road_addresses';return decision;}
  const sourceLocality=explicitLocality(row.address);
  const targetLocalities=[...new Set([target.address,target.roadAddress??'',target.lotAddress??''].map(explicitLocality).filter((s):s is string=>s!==null))];
  if(targetLocalities.length>1||sourceLocality&&targetLocalities.some(s=>s!==sourceLocality)){decision.reason='explicit_locality_conflict';return decision;}
  if(region.status!=='matched'||region.province!=='인천광역시'){decision.reason='target_region_conflict_or_unresolved';return decision;}
  decision.status='matched';decision.targetId=target.id;decision.reason=usingFullOriginal?'unique_exact_name_and_full_original_address':'unique_exact_name_and_full_road_address';return decision;
 });
 // Reconcile the entire bipartite graph before accepting anything, never first-match wins.
 const users=new Map<string,AccessibilityJoinDecision[]>();
 for(const d of decisions)for(const id of d.candidateIds){const found=users.get(id)??[];found.push(d);users.set(id,found);}
 for(const d of decisions)if(d.status==='matched'&&users.get(d.targetId!)!.length!==1){d.status='held';delete d.targetId;d.reason='multiple_source_buildings_or_rows';}
 return decisions;
}
