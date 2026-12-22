export interface SourceTableCell {text:string;address:{colAddr:string;rowAddr?:string};span?:{colSpan:string;rowSpan:string}}
export interface SourceTable {rows:SourceTableCell[][]}
export interface FacilityDesignation {stage:number;sequence:number;area:string;name:string;registeredCapacity:number;address:string;operation:'unknown';remainingPlaces:null;entranceVerified:false;access:'unknown'}
export function reviewDesignationTable(table:SourceTable,stage:number,expectedCount:number) {
  if(![1,2,3].includes(stage))throw new Error('대피 단계 확인 필요');
  let area='';const records:FacilityDesignation[]=[],seen=new Set<number>(),quarantined:Array<{stage:number;sequence:number;reason:string}>=[];
  for(const row of table.rows.slice(2)){
    const cols=new Map<number,string>();for(const cell of row){const col=Number(cell.address.colAddr);if(!Number.isSafeInteger(col)||cols.has(col))throw new Error('표의 셀 위치 중복·오류');cols.set(col,cell.text.trim());}
    const sequence=Number(cols.get(0));if(!Number.isSafeInteger(sequence)||sequence<1||seen.has(sequence))throw new Error('시설 일련번호 누락·중복');seen.add(sequence);
    if(cols.get(1))area=cols.get(1)!;
    const name=cols.get(2),capacity=cols.get(3),address=cols.get(4);
    if(!area||!name||!address||!capacity||!/^\d+(?:,\d{3})*$/.test(capacity)){quarantined.push({stage,sequence,reason:'필수 시설 정보 누락 또는 병합 셀: 이전 시설명·정원을 자동 복사하지 않음'});continue;}
    const registeredCapacity=Number(capacity.replaceAll(',',''));if(!Number.isSafeInteger(registeredCapacity)||registeredCapacity<1){quarantined.push({stage,sequence,reason:'등록 정원 확인 필요'});continue;}
    records.push({stage,sequence,area,name,address,registeredCapacity,operation:'unknown',remainingPlaces:null,entranceVerified:false,access:'unknown'});
  }
  if(seen.size!==expectedCount||Array.from({length:expectedCount},(_,i)=>i+1).some(value=>!seen.has(value)))throw new Error('원본 합계·시설 번호와 판독 건수가 다릅니다.');
  return {records,quarantined,numberedRows:seen.size};
}
export function parseDesignationTable(table:SourceTable,stage:number,expectedCount:number) {
  const result=reviewDesignationTable(table,stage,expectedCount);if(result.quarantined.length)throw new Error('필수 시설 정보 누락: 검토용 격리 필요');return result.records;
}
export const facilityNameKey=(value:string)=>value.normalize('NFKC').replace(/[\s()·]/g,'');
export function roadAddressKey(value:string):string|null {
  const address=value.normalize('NFKC'),match=address.match(/([가-힣0-9·]+(?:대로|로|길))\s*(\d+(?:-\d+)?)/);
  return match?match[1]+' '+match[2]:null;
}
export function compareFacilityDesignation(cached:{name:string;address:string;capacity?:number|null},rows:FacilityDesignation[]) {
  const candidates=rows.filter(row=>facilityNameKey(row.name)===facilityNameKey(cached.name));
  const key=roadAddressKey(cached.address);
  return candidates.map(row=>({stage:row.stage,sequence:row.sequence,name:row.name,address:row.address,registeredCapacity:row.registeredCapacity,
    sameNameAndRoadAddress:!!key&&key===roadAddressKey(row.address),capacityChanged:cached.capacity==null?null:cached.capacity!==row.registeredCapacity,
    operationalEvidenceEligible:false,entranceVerified:false,remainingPlaces:null}));
}
