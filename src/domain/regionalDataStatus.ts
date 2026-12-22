import type { LiveLoadingSources, LiveSnapshot } from '../types';
import { dataReception, type FeedState } from './dataReception';
import { forecastPresentation } from './forecastPresentation';
import { QUERY_LOCATION_PRESETS } from './queryLocations';

// Navigation/coverage disclosure only. These are not catchment polygons,
// provider service guarantees, or evidence of a successful regional API call.
export const NATIONAL_REGIONS = [
  { id: 'seoul', name: '서울특별시' }, { id: 'busan', name: '부산광역시' },
  { id: 'daegu', name: '대구광역시' }, { id: 'incheon', name: '인천광역시' },
  { id: 'gwangju', name: '광주광역시' }, { id: 'daejeon', name: '대전광역시' },
  { id: 'ulsan', name: '울산광역시' }, { id: 'sejong', name: '세종특별자치시' },
  { id: 'gyeonggi', name: '경기도' }, { id: 'gangwon', name: '강원특별자치도' },
  { id: 'chungbuk', name: '충청북도' }, { id: 'chungnam', name: '충청남도' },
  { id: 'jeonbuk', name: '전북특별자치도' }, { id: 'jeonnam', name: '전라남도' },
  { id: 'gyeongbuk', name: '경상북도' }, { id: 'gyeongnam', name: '경상남도' },
  { id: 'jeju', name: '제주특별자치도' },
] as const;
export type NationalRegionId = typeof NATIONAL_REGIONS[number]['id'];
export type RegionSelection = NationalRegionId | 'current';
const referenceRegionIds: Record<keyof typeof QUERY_LOCATION_PRESETS, NationalRegionId> = {
  geoje: 'gyeongnam', jeonju: 'jeonbuk', cheongju: 'chungbuk', cheonan: 'chungnam',
};
export type RegionalFeedState = FeedState | 'unlinked' | 'unqueried' | 'synthetic' | 'offline' | 'empty' | 'error';
export interface RegionalFeedStatus {
  id: 'weather' | 'forecast' | 'river' | 'traffic' | 'shelters' | 'radar' | 'officialAlerts' | 'walking' | 'skTraffic';
  label: string; state: RegionalFeedState; detail: string; at?: string; targetAt?: string; pending?: boolean;
}
export const REGIONAL_STATE_LABELS: Record<RegionalFeedState, string> = {
  received: '정상 수신 · 유효 자료', retained: '유효시간 내 이전 자료', stale: '오래됨·시각 미확인',
  missing: '유효 자료 미확인', waiting: '조회 중', unlinked: '앱 미연계',
  unqueried: '지역별 조회 미실시', synthetic: '합성 시연', offline: '오프라인 · 최신 미확인',
  empty: '자료 없음 · 조회 범위 0건', error: '수신 실패·이용 불가',
};

// Only identify one of our explicitly named public reference points. Do not
// infer a province/catchment from an arbitrary GPS coordinate or address string.
export function publicReferenceRegion(snapshot: LiveSnapshot | null) {
  if (!snapshot) return undefined;
  for (const [key, point] of Object.entries(QUERY_LOCATION_PRESETS)) {
    if (Math.abs(snapshot.location.lat - point.lat) < 1e-8 && Math.abs(snapshot.location.lng - point.lng) < 1e-8) {
      const id = referenceRegionIds[key as keyof typeof QUERY_LOCATION_PRESETS];
      return { id, name: NATIONAL_REGIONS.find(region => region.id === id)!.name, point: point.name };
    }
  }
  return undefined;
}

const catalog: Array<Pick<RegionalFeedStatus, 'id' | 'label'>> = [
  { id: 'weather', label: '기상청 강수 관측' }, { id: 'forecast', label: '기상청 다음 1시간 예보' },
  { id: 'river', label: '홍수통제소 수위' }, { id: 'traffic', label: 'UTIC 도로 위험' },
  { id: 'shelters', label: '행정안전부 등록 대피시설' }, { id: 'radar', label: '기상청 레이더' },
  { id: 'officialAlerts', label: '공식 재난문자' }, { id: 'walking', label: 'TMAP 보행자 길찾기' },
  { id: 'skTraffic', label: 'SK 교통정보' },
];
const unlinked: Partial<Record<RegionalFeedStatus['id'], string>> = {
  officialAlerts: '공식 재난문자는 앱에 연계되지 않았습니다. 휴대폰 재난문자와 지자체 안내를 따르세요.',
  walking: '플랫폼 이용 승인과 앱 연계·지역별 응답 검증은 다릅니다. 보행 경로는 아직 제공하지 않습니다.',
  skTraffic: '플랫폼 이용 승인만으로 수신 완료로 표시하지 않습니다. 기존 UTIC 도로 위험정보와 별개입니다.',
};

export function regionalDataStatus(snapshot: LiveSnapshot | null, {
  selection = 'current', now = Date.now(), pending, offline = false, synthetic = false,
}: { selection?: RegionSelection; now?: number; pending?: LiveLoadingSources; offline?: boolean; synthetic?: boolean } = {}) {
  const reference = publicReferenceRegion(snapshot);
  const region = NATIONAL_REGIONS.find(item => item.id === selection);
  const currentPoint = selection === 'current' || Boolean(region && reference?.id === region.id);
  const title = region ? `${region.name} · 자료 확인 범위` : '현재 조회 지점 · 자료 상태';
  const scope = !currentPoint ? '이 지역에 연결된 현재 조회 지점이 없습니다.'
    : reference ? `${reference.name} · ${reference.point} 한 지점의 자료만 표시합니다.`
    : '행정구역 미확인 · 현재 선택 지점의 자료만 표시합니다. 좌표로 행정경계를 추정하지 않습니다.';
  const reception = dataReception(snapshot, now, offline, pending);
  const forecast = forecastPresentation(snapshot?.weather, { now, pending: pending?.weather, offline });
  const rows: RegionalFeedStatus[] = catalog.map(item => {
    if (unlinked[item.id]) return { ...item, state: 'unlinked', detail: unlinked[item.id]! };
    if (synthetic) return { ...item, state: 'synthetic', detail: '현재 화면은 합성 시연입니다. 실제 지역별 수신 성공의 근거가 아닙니다.' };
    if (!currentPoint) return { ...item, state: 'unqueried', detail: '이 지역의 현재 수신 기록이 없습니다. 자료 없음·미지원·안전으로 단정하지 않습니다.' };
    if (item.id === 'forecast') {
      const state: RegionalFeedState = offline ? 'offline' : !snapshot ? 'waiting' : forecast.ready ? 'received'
        : forecast.state === 'waiting' ? 'waiting' : snapshot.weather.ok === false ? 'error'
        : ['old-issue', 'target-passed', 'unknown-time', 'future-issue', 'invalid-order', 'outside-hour'].includes(forecast.state) ? 'stale' : 'missing';
      return { ...item, state, at: forecast.issued?.iso, targetAt: forecast.target?.iso, pending: pending?.weather,
        detail: state === 'waiting' ? '예보 응답을 기다리는 중이며 수신 완료가 아닙니다.' : forecast.notice };
    }
    const feed = reception.find(value => value.id === item.id)!;
    let detail = item.id === 'weather' ? '원래 관측시각 기준 강수 수신입니다. 예보 수신 성공과 별개입니다.'
      : item.id === 'river' ? '수위 수신과 해당 지역 위험점수 적용은 별개입니다. 동일 유역·공식 기준 검증이 필요합니다.'
      : item.id === 'traffic' ? '주변 위험정보 0건이어도 미신고 침수나 통행 안전을 보장하지 않습니다.'
      : item.id === 'shelters' ? '등록 명단입니다. 현재 개방·대피용 출입구·접근·빈자리는 미확인입니다.'
      : '레이더는 보조자료입니다. 현재 지역 침수 예측·위험점수에 사용하지 않습니다.';
    if (feed.state === 'waiting') detail = '기관 응답을 기다리는 중이며 수신 완료가 아닙니다.';
    else if (feed.state === 'missing') detail = '유효 자료를 확인하지 못했습니다. 실제 자료 없음이나 지역 미지원으로 단정하지 않습니다. ' + detail;
    else if (feed.state === 'stale') detail = '관측·수신 시각이 오래됐거나 확인되지 않습니다. 최신 자료로 해석하지 않습니다. ' + detail;
    else if (feed.state === 'retained') detail = '최근 갱신 실패 뒤 유효시간 내 이전 정상자료입니다. 자료 시각을 새로 바꾸지 않습니다. ' + detail;
    if (offline) detail = '오프라인으로 최신 상태를 확인할 수 없습니다. ' + detail;
    const provider = item.id === 'weather' ? snapshot?.weather : item.id === 'river' ? snapshot?.river
      : item.id === 'traffic' ? snapshot?.traffic : item.id === 'shelters' ? snapshot?.shelters : snapshot?.radar;
    // Only a fresh, validated successful list can mean confirmed zero records.
    // Failed, omitted, expired and unqueried lists must never become "no data".
    const empty = feed.state === 'received' && (item.id === 'traffic' ? snapshot?.traffic?.items?.length === 0
      : item.id === 'shelters' ? snapshot?.shelters?.items?.length === 0 : false);
    const failed = feed.state === 'missing' && provider?.ok === false;
    if (empty) detail = '정상 응답에서 이 조회 범위에 해당하는 자료가 0건입니다. 지역 전체의 자료 부재나 안전을 뜻하지 않습니다. ' + detail;
    if (failed) detail = '수신 또는 이용이 실패해 자료 유무를 판단할 수 없습니다. ' + detail;
    return { ...item, state: offline ? 'offline' : empty ? 'empty' : failed ? 'error' : feed.state, at: feed.at, pending: feed.pending, detail };
  });
  return { title, scope, currentPoint, reference, rows,
    warning: '아래 17개 시·도는 기존 수위·도로 자료의 비교 범위이며 최신 기상청 조회표와 구분합니다. 제공·정확도 검증 완료 지역이 아닙니다. 제주·도서·시군구와 모든 도로의 응답·경로 안전성은 별도 검증이 필요합니다.' };
}
