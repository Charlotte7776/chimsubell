export function shelterRecordId(r:any){return `${String(r?.ARCD??'').trim()}:${String(r?.ACMDFCLTY_SN??'').trim()}`;}
export function validateShelterRecords(records:any[],expected:number){
  if(!Array.isArray(records)||records.length!==expected)throw Error('SHELTER_PAGE_COUNT');
  const ids=new Set<string>();const valid:any[]=[];let invalid=0;
  for(const r of records){
    const id=shelterRecordId(r);
    if(!String(r?.ARCD??'').trim()||!String(r?.ACMDFCLTY_SN??'').trim()||ids.has(id))throw Error('SHELTER_DUPLICATE_ID');ids.add(id);
    const numeric=(v:unknown)=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v));
    if(!numeric(r.LA)||!numeric(r.LO)||Number(r.LA)<32||Number(r.LA)>39||Number(r.LO)<124||Number(r.LO)>132||!String(r.VT_ACMDFCLTY_NM??'').trim()){invalid++;continue;}
    valid.push(r);
  }
  return {records:valid,invalidCount:invalid,sourceCount:expected};
}
