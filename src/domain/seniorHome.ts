import type { AIRiskAnalysis } from '../types';
import type { HomeDisclosure } from './homePresentation';
import { riskActionForDisplay } from './riskCommunication';

// Presentation only. Never replace an elevated stage with a reassuring summary
// because another source is pending or the device lost its connection.
export function seniorHomePresentation(risk: AIRiskAnalysis, disclosure: HomeDisclosure, { synthetic = false, offline = false } = {}) {
  const elevated = risk.level === '위험' || risk.level === '경계';
  const level = risk.level ?? '판단 보류';
  const title = elevated ? riskActionForDisplay(risk) : '물이 고인 길은 피하세요';
  const status = synthetic ? `합성 시연 · ${level}` : offline ? `마지막 판단 ${level} · 최신 미확인` : `관측 기반 위험 수준 · ${level}`;
  const explanation = synthetic ? '실제 관측이나 공식 경보가 아닌 시연이에요.'
    : offline ? '통신이 끊겨 최신 정보를 확인할 수 없어요. 휴대폰 재난문자와 현장 통제를 확인하세요.'
    : elevated ? '공식 대피 안내와 현장 통제를 먼저 따라 주세요.'
    : disclosure.pending ? '기관 자료를 확인 중이에요. 아직 위험 수준을 확정할 수 없어요.'
    : level === '판단 보류' ? '자료가 부족해 위험 수준을 확정할 수 없어요.'
    : level === '낮음' ? '‘낮음’은 안전하다는 뜻이 아니에요. 주변 상황과 공식 안내를 확인하세요.'
    : '하천변·저지대의 변화를 살피고, 이동 전에 주변 상황을 확인하세요.';
  return { title, status, explanation, elevated, level };
}
