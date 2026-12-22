import registry from '../data/incheonShelterAccessibility.json';
import {isDatedShelterAccessibility,type DatedShelterAccessibility} from '../domain/shelterAccessibility';
import type {AccessibilityTarget} from '../validation/shelterAccessibilityJoin';
export type AccessibilityLink={facilityId:string;targetIdentity:string;reference:DatedShelterAccessibility};
export const accessibilityTargetIdentity=(item:AccessibilityTarget)=>JSON.stringify([
 item.id,item.name,item.address,item.province,item.regionCode??'',item.roadAddress??'',item.lotAddress??''
]);
export function linkedShelterAccessibility(item:AccessibilityTarget,links:readonly AccessibilityLink[]=registry.links as AccessibilityLink[]):DatedShelterAccessibility|undefined {
 const found=links.filter(r=>r.facilityId===item.id);
 if(found.length!==1||found[0].targetIdentity!==accessibilityTargetIdentity(item)||!isDatedShelterAccessibility(found[0].reference))return undefined;
 // Whitelisted historical attributes only. Never create FacilityCheck, current
 // opening, remainingPlaces, an entrance point, wheelchairAccessible or rank inputs.
 return {...found[0].reference};
}
