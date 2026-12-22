import type { LiveRiver } from '../types';

export function riverApplicabilityLabel(river?: LiveRiver): string {
  if (river?.thresholdAvailable && river.basinMatched) return '유역·기준수위 확인';
  if (river?.thresholdAvailable) return '기준수위 확인 · 위험점수에서 제외(관측소 유역 미확인)';
  return river?.thresholdValidation === 'invalid-order' ? '위험점수에서 제외(기준수위 순서 불일치·유역 검증 필요)' : '위험점수에서 제외(기준수위·유역 검증 필요)';
}

// Internal reference bins, not official warnings or a site-specific safety assessment.
// A missing threshold must never be replaced with a threshold from another level.
export function referenceWaterStatus(value:number|null,t:{attention:number;warning:number;alarm:number;severe:number}):LiveRiver['status']|undefined {
  if(value===null||!Number.isFinite(value))return undefined;
  const levels=[t.attention,t.warning,t.alarm,t.severe];
  if(levels.some(n=>!Number.isFinite(n)||n<=0)||levels.some((n,i)=>i>0&&levels[i-1]>=n))return undefined;
  // Nakdong official flood-information table: inclusive lower / exclusive upper.
  // Use each station's source thresholds, never Dokbong's values for other stations.
  return value>=t.severe?'위험':value>=t.alarm?'경계':value>=t.warning?'주의':value>=t.attention?'관심':'안전';
}

export function riverReferenceLabel(status:LiveRiver['status']|undefined):string {
  if(status==='안전')return '관심 기준 미만';
  if(status==='위험')return '기준수위 심각';
  return status?`기준수위 ${status}`:'기준수위 미확인';
}
