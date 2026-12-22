export const INCHEON_ACCESSIBILITY_URL='https://www.incheon.go.kr/safe/SAFE060301/3004237';
export type DatedShelterAccessibility={
 kind:'dated_accessibility_reference';source:'인천광역시';sourceUrl:string;license:'공공누리 출처표시';
 referenceMonth:'2025-03';publicationDate:'2025-04-01';sourceRow:number;
 detailBuilding:string;entranceAccessibility:string;accessibleToilet:string;
 currentOpening:'unknown';vacancy:'unknown';entranceLocation:'unverified';walkingAccess:'unverified';
};
export function isDatedShelterAccessibility(value:unknown):value is DatedShelterAccessibility {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const v=value as Record<string,unknown>;
 const fields=['kind','source','sourceUrl','license','referenceMonth','publicationDate','sourceRow','detailBuilding','entranceAccessibility','accessibleToilet','currentOpening','vacancy','entranceLocation','walkingAccess'];
 return Object.keys(v).every(k=>fields.includes(k))&&fields.every(k=>k in v)&&
 v.kind==='dated_accessibility_reference'&&v.source==='인천광역시'&&v.sourceUrl===INCHEON_ACCESSIBILITY_URL&&v.license==='공공누리 출처표시'&&
 v.referenceMonth==='2025-03'&&v.publicationDate==='2025-04-01'&&Number.isSafeInteger(v.sourceRow)&&Number(v.sourceRow)>=5&&Number(v.sourceRow)<=617&&
 ['detailBuilding','entranceAccessibility','accessibleToilet'].every(k=>typeof v[k]==='string'&&v[k].length<=500)&&
 v.currentOpening==='unknown'&&v.vacancy==='unknown'&&v.entranceLocation==='unverified'&&v.walkingAccess==='unverified';
}
