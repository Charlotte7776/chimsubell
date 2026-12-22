import { distanceMeters } from '../domain/routing';
import { validInventory, type UnderpassInventory } from '../domain/routeInventory';

export function auditUnderpassEvidence(value: unknown, sourceRows: Record<string,string>[]) {
  if (!validInventory(value as UnderpassInventory)) throw new Error('공식 지하차도 목록 형식을 확인하세요.');
  const inventory=value as UnderpassInventory;
  return inventory.items.map(item=>{
    const originals=sourceRows.filter(row=>row['터널명']?.trim()===item.name);
    const source=originals.length===1?originals[0]:null;
    const sourceMatches=!!source&&Number(source['터널시작점위도'])===item.start.lat&&Number(source['터널시작점경도'])===item.start.lng&&
      Number(source['터널종료점위도'])===item.end.lat&&Number(source['터널종료점경도'])===item.end.lng&&Number(source['터널연장'])===item.registeredLengthM;
    const chord=distanceMeters(item.start,item.end),difference=chord-item.registeredLengthM;
    // Existing intake's review heuristic, NOT a statutory engineering tolerance.
    const lengthConflict=Math.abs(difference)>Math.max(40,item.registeredLengthM*.5);
    return {id:item.id,name:item.name,sourceMatches,endpointDistanceM:Math.round(chord*10)/10,registeredLengthM:item.registeredLengthM,
      differenceM:Math.round(difference*10)/10,lengthConflict,storedQuality:item.quality,
      requiresReview:!sourceMatches||lengthConflict||item.quality!=='endpoint-approximation',
      coordinateRole:'registered endpoints, not surveyed entrance/road centreline',usableAsClosureGeometry:false,
      decision:!sourceMatches?'원본 대조 실패: 격리 검토':lengthConflict?'원본 자체의 연장·좌표 불일치: 임의 수정 금지':'끝점 근사자료만 확인: 실제 도로 선형·통제구간으로 승격 금지'};
  });
}
