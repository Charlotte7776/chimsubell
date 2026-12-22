import { observationTime, RISK_POLICY } from './risk';

export type ObservationTimingOptions = { observedAt?: string; now?: number; synthetic?: boolean; pending?: boolean; offline?: boolean };
export type ObservationTiming = {
  state: 'synthetic' | 'waiting' | 'unknown' | 'future' | 'recent' | 'elapsed' | 'expired';
  clockLabel: string; ageLabel: string; notice: string; refreshNote?: string;
  dateTime?: string; timeUsable: boolean;
};

// Presentation only. The 60-minute emphasis is a UI age notice, NOT an official
// delay threshold. Expiry follows the existing risk policy without changing it.
export function observationTiming({ observedAt, now = Date.now(), synthetic = false, pending = false, offline = false }: ObservationTimingOptions): ObservationTiming {
  if (synthetic) return { state: 'synthetic', clockLabel: '시연 관측', ageLabel: '실제 관측시각 없음', notice: '합성 자료 · 실제 강수 관측이 아닙니다.', timeUsable: true };
  const refreshNote = offline ? '오프라인 · 자료를 갱신할 수 없습니다.' : pending ? '갱신 중 · 원래 관측시각 유지' : undefined;
  const time = observationTime(observedAt);
  if (!Number.isFinite(time) || !Number.isFinite(now)) return {
    state: pending && !observedAt ? 'waiting' : 'unknown', clockLabel: pending && !observedAt ? '관측 조회 중' : '관측시각 미확인',
    ageLabel: '경과시간 미확인', notice: '시각 확인 전에는 최신 자료로 해석하지 마세요.', refreshNote, timeUsable: false,
  };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(time).map(p => [p.type, p.value]));
  const clockLabel = `관측 ${parts.month}/${parts.day} ${parts.hour}:${parts.minute} KST`, dateTime = new Date(time).toISOString();
  const age = now - time;
  if (age < 0) return { state: 'future', clockLabel, dateTime, ageLabel: '기기 시각보다 이후', notice: '관측시각·기기 시계를 확인하세요.', refreshNote, timeUsable: age >= -5 * 60000 };
  const minutes = Math.floor(age / 60000), expired = age > RISK_POLICY.maxWeatherAgeMinutes * 60000;
  return { state: expired ? 'expired' : age >= 60 * 60000 ? 'elapsed' : 'recent', clockLabel, dateTime,
    ageLabel: minutes < 1 ? '1분 미만 전 자료' : `${minutes.toLocaleString('ko-KR')}분 전 자료`,
    notice: expired ? `유효기간 ${RISK_POLICY.maxWeatherAgeMinutes}분 초과 · 관측값 표시·판단 제외`
      : age >= 60 * 60000 ? '1시간 이상 지난 관측 · 지금 내리는 비와 다를 수 있습니다.'
      : '관측 당시 값 · 지금 내리는 비와 다를 수 있습니다.', refreshNote, timeUsable: !expired };
}
