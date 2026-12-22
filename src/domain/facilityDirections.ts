import type { Shelter } from '../types';
import { walkHandoff } from './navigationHandoff';
import { usableFacilityCheck } from './operations';

// Destination-only handoff, deliberately separate from a checked vehicle route.
// No route result, score, user GPS or claim of flood-safe passage is exported.
export function facilityDirections(shelter:Shelter|undefined,synthetic:boolean,eligible=true,now=Date.now()) {
  const deny=(reason:string)=>({allowed:false as const,reason,destination:null});
  if(!eligible)return deny('개방·접근 제한 등으로 이 시설 안내를 보류해요.');
  if(shelter?.status==='폐쇄')return deny('폐쇄로 표시된 시설의 안내를 보류해요.');
  const check=shelter?.operationalEvidence;
  if(check&&shelter&&check.shelterId===shelter.id&&usableFacilityCheck(check,now)&&
    (check.operation==='closed'||check.access==='blocked'||check.remainingPlaces===0))return deny('확인된 폐쇄·접근 제한 또는 남은 자리 없음으로 안내를 보류해요.');
  // 11-25 사용자 요청: 시연에서도 카카오맵·카카오내비가 실제로 열리게 한다. 목적지는 등록 시설 이름·좌표뿐이고
  // 가상 위험·검사 결과·GPS는 넘기지 않으므로 시연 여부로 막지 않는다(폐쇄·접근 제한 보류는 그대로).
  // 단, 훈련 흐름의 '가상 A/B 대피시설'은 실재하지 않는 좌표라 외부 앱으로 넘기지 않는다(Codex 검토 11-25).
  if(synthetic&&shelter?.id?.startsWith('training-'))return deny('훈련용 가상 시설이라 외부 길안내는 열지 않아요.');
  return walkHandoff(shelter&&check&&check.shelterId!==shelter.id?{...shelter,operationalEvidence:undefined}:shelter,false,now);
}
