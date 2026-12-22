import { useMemo } from 'react';
import { useAppContext } from '../AppContext';
import { useOfficialAlertFeed } from './OfficialAlertFeed';
import { nearestFacilities } from '../domain/citizenPresentation';
import { shelterPicks, type ShelterPick } from '../domain/shelterPicks';
import { ALERT_RELEVANCE_POLICY } from '../domain/alertRelevance';
import type { AlertCheck } from '../domain/alertRelevance';
import type { SpeechExtras } from '../domain/seniorSpeech';
import { easyOfCheck } from './AlertCheckCard';

/* 11-19 대피소 추천 순서(빼기 → 뒤로 → 앞으로 → 거리순). 대피시설 화면과 음성 안내가 같은 순서를 쓴다. */
export function useShelterPicks(): ShelterPick[] {
  const { shelterRecommendations, mockData } = useAppContext();
  const feed = useOfficialAlertFeed();
  const hazardKey = feed.pins.map(p => p.name + p.issuedAt).join('|');
  const hazards = useMemo(() => { const since = Date.now() - ALERT_RELEVANCE_POLICY.windowHours * 3600000;
    return feed.pins.filter(p => Date.parse(p.issuedAt) >= since && (ALERT_RELEVANCE_POLICY.nearActions as readonly string[]).includes(p.action)); }, [hazardKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => shelterPicks(nearestFacilities(shelterRecommendations, mockData.userLocation), hazards), [shelterRecommendations, mockData.userLocation, hazards]);
}

/* 11-21 장애인 모드 음성에 넣을 새 카드 내용: 2단계 판단 행동 문장, 추천 1순위 대피소, 확인된 위험 구간. */
// 11-23 홍수위험지도 침수 예상 구역도 읽는다(화면 한 줄과 같은 판정).
export function useVoiceExtras(check: AlertCheck | undefined): Pick<SpeechExtras, 'alert' | 'shelter' | 'confirmed' | 'flood'> {
  const { community, mockData } = useAppContext();
  const top = useShelterPicks().find(p => p.rank === 1);
  const flood = mockData.aiAnalysis.floodZone;
  return {
    // 11-23 쉬운 말이 있으면 그 문장을 읽는다(없으면 규칙 행동 문장).
    alert: check?.state === 'triggered' ? easyOfCheck(check)?.ko ?? check.action : null,
    shelter: top ? { name: top.item.shelter.name, km: top.distanceKm } : null,
    confirmed: Boolean(community?.hazards.some(z => z.id.startsWith('confirmed:'))),
    flood: flood ? { raised: flood.raised } : null,
  };
}
