import type { Shelter, ShelterRecommendation, RiskZone } from '../types';
import { activeHazards, intersectsHazard, validPoint } from './routing';
import {usableFacilityCheck} from './operations';
import {nonWeatherClosure} from './risk';

// A transparent first-pass ranking. It does not claim that a shelter is open or that its route is safe.
export function rankShelters(shelters: Shelter[], hazards: RiskZone[] = [], now=Date.now()): ShelterRecommendation[] {
  const ranked = shelters.map(shelter => {
    const evidence=usableFacilityCheck(shelter.operationalEvidence,now)?shelter.operationalEvidence:undefined;
    // 11-24 점검: 근처 공사·사고 차량 통제(침수 무관) 때문에 대피소를 추천에서 빼지 않는다.
    const overlaps=activeHazards(hazards,now).filter(z=>!nonWeatherClosure(z)).some(z=>intersectsHazard(evidence?.entrance?[shelter,evidence.entrance]:[shelter],z));
    const eligible = shelter.status !== '폐쇄' && evidence?.operation!=='closed' && evidence?.access!=='blocked' && evidence?.remainingPlaces!==0 && validPoint(shelter) && Number.isFinite(shelter.distance) && shelter.distance>=0 && !overlaps;
    const distanceScore = Math.max(0, 60 - Math.min(60, shelter.distance * 12));
    const operationScore = shelter.status === '운영중' ? 15 : shelter.status === '운영정보 미제공' ? 5 : shelter.status === '혼잡' ? 2 : 0;
    const capacityScore = shelter.capacity && shelter.capacity > 0 ? Math.min(10, Math.log10(shelter.capacity + 1) * 4) : 0;
    const score = eligible ? Math.round(distanceScore + operationScore + (shelter.isHigherGround ? 10 : 0) + (shelter.wheelchairAccessible ? 5 : 0) + capacityScore) : 0;
    const reasons = [
      overlaps?'수신 위험구역과 중첩 · 추천 제외':'',
      evidence?.access==='blocked'?'확인 시점 진입부 차단 · 검토 제외':'',
      evidence?.remainingPlaces===0?'확인 시점 남은 자리 0명 · 검토 제외':'',
      `직선 ${shelter.distance.toFixed(2)}km`,
      shelter.status === '운영정보 미제공' ? '개방 여부 확인 필요' : shelter.status,
      shelter.capacity && shelter.capacity > 0 ? `등록 수용인원 ${shelter.capacity.toLocaleString()}명` : '수용인원 미제공',
      shelter.isHigherGround ? '시연자료상 고지대' : '',
      shelter.wheelchairAccessible ? '휠체어 접근 표시' : '',
    ].filter(Boolean);
    const requiredChecks = ['침수·통제 구간과 경로 대조', '시설 마지막 진입부 현장 확인'];
    if (shelter.status !== '운영중') requiredChecks.unshift('실제 개방·수용 가능 여부 확인');
    return { shelter, rank: 0, score, eligible, label: eligible ? '후보' as const : '제외' as const, reasons, requiredChecks };
  }).sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score || a.shelter.distance - b.shelter.distance);
  return ranked.map((item, index) => ({ ...item, rank: index + 1, label: item.eligible ? (index === 0 ? '1차 추천' : '후보') : '제외' }));
}
