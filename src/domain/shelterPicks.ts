// 11-19 대피소 추천 3곳(본선 멘토링: "세 곳을 등급으로 추천하고 사용자가 고르게").
// 순서 규칙(사용자 확정):
//  1) 빼기: 폐쇄·마감·침수됨(진입 차단)·안내 보류 시설
//  2) 뒤로 보내기: 재난문자 속 통제·침수·대피 장소가 시설 500m 안 / 혼잡
//  3) 앞으로 당기기: 개방 확인(재난문자·관제)
//  4) 나머지는 거리순(직선 2km 안을 먼저)
// 시설이 안전하다는 보장이 아니다. 현장·지자체 안내가 우선.
import type { ShelterRecommendation } from '../types';
import { facilityLiveStatus } from './operations';
import { kmBetween } from './alertRelevance';

export const SHELTER_PICK_POLICY = { picks: 3, nearHazardKm: 0.5, walkKm: 2 } as const;
export type HazardPlace = { name: string; action: string; lat: number; lng: number };
export type ShelterPick = { item: ShelterRecommendation; distanceKm: number | null; rank: number | null; tags: string[]; excluded?: string };

export function shelterPicks(entries: { item: ShelterRecommendation; distanceKm: number | null }[], hazards: HazardPlace[] = [], now = Date.now()): ShelterPick[] {
  const scored = entries.map(e => {
    const s = e.item.shelter, live = facilityLiveStatus(s.operationalEvidence, now);
    const excluded = live?.tone === 'flooded' ? '침수 · 추천 제외' : live?.tone === 'closed' || s.status === '폐쇄' ? '폐쇄 · 추천 제외'
      : live?.tone === 'full' ? '마감 · 추천 제외' : !e.item.eligible ? '안내 보류' : undefined;
    const near = hazards.find(h => kmBetween(s, h) <= SHELTER_PICK_POLICY.nearHazardKm);
    const opened = live?.tone === 'open' || live?.tone === 'busy';
    const tags = [opened ? (live!.tone === 'busy' ? '혼잡' : '개방 확인') : '개방 미확인', ...(near ? ['근처 통제 있음'] : [])];
    // 작을수록 앞: 뒤로 보내기(근처 통제 2, 혼잡 1) → 개방 확인 당기기(-1) → 2km 밖(+0.5) → 거리
    const penalty = (near ? 2 : 0) + (live?.tone === 'busy' ? 1 : 0) - (opened && live?.tone !== 'busy' ? 1 : 0) + ((e.distanceKm ?? 99) > SHELTER_PICK_POLICY.walkKm ? 0.5 : 0);
    return { ...e, excluded, tags, penalty };
  });
  const ok = scored.filter(x => !x.excluded).sort((a, b) => a.penalty - b.penalty || (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  const out = scored.filter(x => x.excluded).sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  return [...ok.map((x, i) => ({ item: x.item, distanceKm: x.distanceKm, rank: i < SHELTER_PICK_POLICY.picks ? i + 1 : null, tags: x.tags })),
    ...out.map(x => ({ item: x.item, distanceKm: x.distanceKm, rank: null, tags: x.tags, excluded: x.excluded }))];
}

/* 카드 위 한 줄: "1순위 · 개방 확인 · 0.6km" */
export function pickLine(p: ShelterPick): string {
  const km = p.distanceKm === null ? '거리 미확인' : `${p.distanceKm.toFixed(1)}km`;
  if (p.excluded) return `${p.excluded} · ${km}`;
  return `${p.rank ? `${p.rank}순위` : '다른 시설'} · ${p.tags.join(' · ')} · ${km}`;
}
