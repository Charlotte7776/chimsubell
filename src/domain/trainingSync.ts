// 11-26 /demo(부모)와 시민 앱·관제 iframe(자식)의 훈련 단계 맞추기.
// 단계 번호(0~4)와 시각만 주고받는다. 위치·경로·키 같은 정보는 담지 않는다.
export const TRAINING_STEP_KEY = 'rainpath-training-step';
export const TRAINING_STEP_MAX = 4;
/** 안쪽 화면(iframe)이 단계를 받을 준비가 됐다고 부모 /demo에 알리는 메시지 종류. */
export const TRAINING_READY = 'rainpath-training-ready';
/** 저장된 단계를 처음 열 때 다시 쓰는 기간. 오래된 시연 기록으로 엉뚱한 단계에서 시작하지 않게 한다. */
export const TRAINING_STEP_FRESH_MS = 10 * 60_000;

const validStep = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= TRAINING_STEP_MAX;

/** ?training=0~4 일 때만 단계 번호. 빈 값·범위 밖·문자는 null(훈련 아님). */
export function trainingFromSearch(search: string): number | null {
  const value = new URLSearchParams(search).get('training');
  return value !== null && /^[0-4]$/.test(value) ? Number(value) : null;
}

export function trainingMessage(step: number, at = Date.now()) { return { type: 'rainpath-training-step', step, at }; }

/** 저장소 문자열 또는 postMessage 객체에서 단계를 읽는다. now를 주면 오래된 기록은 버린다. */
export function parseTrainingMessage(raw: unknown, now?: number): number | null {
  let value: unknown = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return null; } }
  if (!value || typeof value !== 'object') return null;
  const v = value as { type?: unknown; step?: unknown; at?: unknown };
  if (v.type !== undefined && v.type !== 'rainpath-training-step') return null;
  if (!validStep(v.step)) return null;
  if (now !== undefined && !(typeof v.at === 'number' && now - v.at >= 0 && now - v.at < TRAINING_STEP_FRESH_MS)) return null;
  return v.step;
}
