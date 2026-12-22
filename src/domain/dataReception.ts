import { isFresh, RISK_POLICY } from './risk';
import {validTrafficList} from './feedValidity';
import { riverApplicabilityLabel } from './river';
import type { LiveLoadingSources, LiveSnapshot } from '../types';
import { RADAR_MAX_AGE_MINUTES, usableRadar } from './radar';

export type FeedState = 'received' | 'retained' | 'stale' | 'missing' | 'waiting';
export interface FeedStatus {
  id: 'weather' | 'river' | 'traffic' | 'shelters' | 'radar';
  label: string; state: FeedState; at?: string; detail: string; pending?: boolean;
}
export const FEED_LABELS: Record<FeedState, string> = {
  received: '수신', retained: '이전 정상자료', stale: '지연·시각 미확인', missing: '미수신', waiting: '수신 대기',
};
// Provider receipt is not weighted risk coverage. Demo/key configuration is not receipt.
export function feedStateLabel(feed: FeedStatus): string {
  return feed.pending ? feed.state === 'waiting' ? '조회 중' : `${FEED_LABELS[feed.state]} · 갱신 중` : FEED_LABELS[feed.state];
}
export function dataReception(snapshot: LiveSnapshot | null, now = Date.now(), offline = false, pending?: LiveLoadingSources): FeedStatus[] {
  const state = (ok: boolean | undefined, at: string | undefined, minutes: number, loading = false): FeedState =>
    !snapshot || (loading && !ok && !offline) ? 'waiting' : !ok ? 'missing' : offline || !isFresh(at, minutes, now) ? 'stale' : 'received';
  const weather = snapshot?.weather, river = snapshot?.river, traffic = snapshot?.traffic;
  const shelters = snapshot?.shelters, radar = snapshot?.radar;
  const weatherState = state(weather?.ok && Number.isFinite(weather.currentRainfall) && weather.currentRainfall!>=0, weather?.observedAt, RISK_POLICY.maxWeatherAgeMinutes, pending?.weather);
  const riverState = state(river?.ok && Number.isFinite(river.waterLevel), river?.observedAt, RISK_POLICY.maxRiverAgeMinutes, pending?.river);
  const trafficState = state(validTrafficList(traffic), traffic?.fetchedAt, RISK_POLICY.maxTrafficAgeMinutes, pending?.traffic);
  let radarState = state(radar?.ok && radar?.connected && radar?.dataAvailable === true, radar?.observedAt, RADAR_MAX_AGE_MINUTES, pending?.radar);
  if (radar?.usingLastValid && radarState === 'received') radarState = usableRadar(radar, now) ? 'retained' : 'stale';
  return [
    { id: 'weather', label: '기상청 강수·예보', state: weatherState, at: weather?.observedAt, pending: pending?.weather,
      detail: weatherState === 'received' ? '관측 시각 기준 수신. 다음 1시간 예보의 유효성은 판단 근거에서 별도 확인합니다.' : weather?.message || '최신 강수 관측을 확인할 수 없어 낮은 위험으로 단정하지 않습니다.' },
    { id: 'river', label: '홍수통제소 수위', state: riverState, at: river?.observedAt, pending: pending?.river,
      detail: riverState === 'received' ? `${river?.stationName || '관측소'}${river?.riverName ? ' · '+river.riverName : ''} 수위 수신. ${river?.transport === 'nakdong-public' ? '낙동강홍수통제소 공개 수문자료로 대체 수신. ' : ''}${riverApplicabilityLabel(river)}.` : river?.message || '수위를 0m나 안전으로 대체하지 않습니다.' },
    { id: 'traffic', label: 'UTIC 도로 위험', state: trafficState, at: traffic?.fetchedAt, pending: pending?.traffic,
      detail: trafficState === 'received' ? `주변 해당 위험정보 ${traffic?.items?.length ?? 0}건. 제보 0건은 통행 안전을 보장하지 않습니다.` : traffic?.message || (traffic?.omittedCount ? `좌표 오류로 제외된 위험정보 ${traffic.omittedCount}건이 있어 목록 검증을 보류합니다.` : '최신 도로 위험정보를 확인하기 전에는 경로 안내를 보류합니다.') },
    { id: 'shelters', label: '행정안전부 대피시설', state: state(shelters?.ok && Array.isArray(shelters.items), shelters?.fetchedAt, 26 * 60, pending?.shelters) /* 11-23 명단은 24시간마다 다시 받기 시작하므로 여유 2시간 */, at: shelters?.fetchedAt, pending: pending?.shelters,
      detail: shelters?.ok ? '등록 시설 목록이며 실시간 개방 여부·남은 자리는 별도 확인이 필요합니다.' : shelters?.message || '등록 시설 목록을 기다리고 있습니다.' },
    { id: 'radar', label: '기상청 레이더 · 보조자료', state: radarState, at: radar?.observedAt, pending: pending?.radar,
      detail: `${radar?.usingLastValid ? radarState === 'retained' ? '최근 갱신 실패 · 유효시간 안의 이전 정상자료를 유지합니다. 표시된 자료 시각은 갱신하지 않았습니다.' : '이전 정상자료의 유효시간이 지났거나 현재 상태를 확인할 수 없습니다. 최신 레이더는 미확인입니다.' : radar?.dataAvailable === true ? `${radar.retryCount ? '재시도 후 ' : ''}레이더 격자 ${radar.width}×${radar.height} 수신 확인.` : radar?.ok && radar?.connected ? '제공기관 연결은 확인했지만 유효한 격자는 미수신입니다.' : '레이더 격자 수신을 확인하지 못했습니다.'} 레이더는 현재 위험점수와 지역 침수 예측에 사용하지 않습니다.` },
  ];
}
