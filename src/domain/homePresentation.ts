import type { AIRiskAnalysis, LiveLoadingSources, LiveSnapshot, WeatherData } from '../types';
import { isFresh, RISK_POLICY } from './risk';
import { riverReferenceLabel } from './river';

export interface HomeDisclosure {
  pending: boolean;
  badges: string[];
  note: string;
}
export function riverObservationLabel(status: WeatherData['riverLevelStatus'] | undefined, scored: boolean, synthetic = false, standardWatershed = false): string {
  const label = riverReferenceLabel(status);
  // 11-19 표준유역 참고: 경계·심각일 때만 위험 단계를 올린다.
  // 홈은 한 화면 원칙에 따라 수위 단계만(설명은 근거 화면).
  if (!synthetic && !scored && standardWatershed) return status ? label : '기준수위 미확인';
  if (!synthetic && !scored) return status ? `${label} · 지역 판단 제외` : '지역 판단 제외';
  return synthetic ? `시연 · ${label}` : label;
}
// UI disclosure only: does not alter the risk score, stage or accepted routes.
export function homeDisclosure({ risk, snapshot, loading = false, pending, synthetic = false, offline = false, now = Date.now() }: {
  risk: AIRiskAnalysis; snapshot: LiveSnapshot | null; loading?: boolean; pending?: LiveLoadingSources; synthetic?: boolean; offline?: boolean; now?: number;
}): HomeDisclosure {
  if (synthetic) return { pending: false, badges: ['합성 시연'], note: '실제 관측·경보가 아닌 시연 데이터입니다.' };
  if (offline) return { pending: false, badges: ['네트워크 끊김'], note: '최신 정보를 확인할 수 없습니다. 재난문자와 현장 통제를 확인하세요.' };
  if (loading && (!snapshot || (!snapshot.weather.ok&&!snapshot.river.ok&&!snapshot.traffic?.ok))) return { pending: true, badges: ['기관 자료 조회 중'], note: '응답을 기다리고 있습니다. 아직 위험 수준을 확정할 수 없습니다.' };
  const available = (id: string) => Boolean(risk.factors?.find(factor => factor.id === id)?.available);
  const badges: string[] = [];
  if (!available('rain')) badges.push(pending?.weather?'강수 조회 중':'강수 미확인');
  if (!available('forecast')) badges.push(pending?.weather?'예보 조회 중':'예보 미확인');
  if (!available('river')) {
    const river = snapshot?.river;
    const explicitVerification = river?.ok && Number.isFinite(river.waterLevel) && isFresh(river.observedAt, RISK_POLICY.maxRiverAgeMinutes, now) && river.basinVerification;
    if (explicitVerification) {
      if (river.thresholdValidation !== 'verified') badges.push(river.thresholdValidation === 'invalid-order' ? '수위 기준 불일치' : '수위 기준 미확인');
      if (!river.basinMatched) badges.push(river.standardWatershed ? '수위 표준유역 참고' : '수위 유역 미확인');
      if (river.thresholdValidation === 'verified' && river.basinMatched) badges.push(river.status === '관심' ? '수위 관심 · 정량 점수 미산정' : '수위 적용 범위 미확인');
    } else badges.push(!river?.ok ? pending?.river ? '수위 조회 중' : '수위 미수신' :
      !Number.isFinite(river.waterLevel) ? '수위 값 미확인' :
      !isFresh(river.observedAt, RISK_POLICY.maxRiverAgeMinutes, now) ? '수위 지연·시각 미확인' :
      '수위 기준·유역 미확인');
  }
  if (!available('traffic')) badges.push(snapshot?.traffic?.ok ? '도로 정보 지연·미확인' : pending?.traffic ? '도로 정보 조회 중' : '도로 정보 미수신');
  return {
    pending: false, badges,
    note: risk.level === '낮음' || risk.level === '주의'
      ? '낮은 지수도 통행 안전을 보장하지 않습니다.'
      : '공식 대피 안내와 현장 통제가 우선입니다.',
  };
}
