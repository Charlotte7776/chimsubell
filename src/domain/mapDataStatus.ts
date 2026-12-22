import type { LiveLoadingSources, LiveSnapshot } from '../types';
import { regionalDataStatus, REGIONAL_STATE_LABELS } from './regionalDataStatus';

export function mapDataStatus(snapshot: LiveSnapshot | null, options: {
  now?: number; pending?: LiveLoadingSources; offline?: boolean; synthetic?: boolean; showHazards?: boolean;
} = {}) {
  const row = regionalDataStatus(snapshot, options).rows.find(item => item.id === 'traffic')!;
  return {
    state: row.state,
    title: options.synthetic ? '합성 시연 · 실제 위험자료 아님'
      : options.showHazards === false ? '위험구간 표시 꺼짐 · 안전 판단 불가' : `도로 위험정보: ${REGIONAL_STATE_LABELS[row.state]}`,
    detail: '빈 지도·표시 0건은 안전을 뜻하지 않습니다. 미신고 침수와 미연계 자료가 있을 수 있습니다. 현장 통제·공식 안내를 따르세요.',
  };
}
