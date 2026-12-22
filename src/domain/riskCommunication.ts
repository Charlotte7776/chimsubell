import type { AIRiskAnalysis } from '../types';

// Capability status, not an alert feed. Application approval is not a working
// connection and must never be presented as zero active alerts.
export const OFFICIAL_ALERT_NOTICE = Object.freeze({
  state: 'unlinked' as const,
  title: '공식 재난문자 미연계',
  detail: '이 앱·웹에서는 재난문자 발령 여부를 확인할 수 없습니다.',
  priority: '휴대폰 재난문자·공식 대피명령·현장 통제를 우선하세요.',
  scoreScope: '공식 재난문자는 현재 위험지수에 반영되지 않습니다.',
});

export function riskStageCaution(level: AIRiskAnalysis['level']): string | null {
  return level === '낮음' ? '‘낮음’은 안전 판정이 아닙니다.' : null;
}

// Presentation only. Preserve the risk stage, score and elevated-risk action.
export function riskActionForDisplay(risk: AIRiskAnalysis): string {
  return risk.level === '낮음'
    ? '휴대폰 재난문자·대피명령·현장 통제를 먼저 확인하세요.'
    : risk.actions?.[0] || '공식 재난문자와 현장 통제를 먼저 확인하세요.';
}
