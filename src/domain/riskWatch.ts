// 11-30 사용자 요청: 앱을 완전히 닫아도 위험 알림이 오게(안드로이드 앱 0.3.12+, 15분마다 서버에 묻는다).
// 서버 /api/risk-watch 가 시민 앱 신호등과 같은 규칙(관측 판단 + 관련 재난문자)으로 최종 단계를 계산한다.
import type {AIRiskAnalysis} from '../types';
import type {AlertCheck} from './alertRelevance';

/** 시민 앱 combinedLight(AlertCheckCard.tsx)와 같은 규칙. 문자 '위험'이면 위험, 문자 '주의'면 기존이 위험·경계가 아닐 때 주의. */
export function watchLevel(risk: AIRiskAnalysis, check: AlertCheck): AIRiskAnalysis['level'] {
  if (check.state !== 'triggered') return risk.level;
  if (check.level === '위험') return '위험';
  return risk.level === '위험' || risk.level === '경계' ? risk.level : '주의';
}

/** 좌표를 소수 셋째 자리(약 100m)로만 받는다. 범위 밖이면 null. */
export function watchPoint(latRaw: unknown, lngRaw: unknown): {lat: number; lng: number} | null {
  const lat = Number(latRaw), lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32.5 || lat > 39 || lng < 124 || lng > 132) return null;
  return {lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000};
}
