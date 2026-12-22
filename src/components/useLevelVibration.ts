import { useEffect, useRef } from 'react';
// (이 파일은 화면 없이 쓰는 훅이다)
import { hasNativeAlarm, nativeVibrate } from './nativeAlarmBridge';
import { VIBRATION_PATTERNS, vibrationLevel, type VibrationLevel } from '../domain/levelVibration';

// 11-22: 단계별 진동을 음성 버튼에서 떼어 낸다. 앱(0.3.5+)이면 앱 진동, 아니면 브라우저 진동, 둘 다 없으면 조용히 넘어간다.
export async function vibrateLevel(level: VibrationLevel | null | undefined) {
  if (!level) return false;
  if (hasNativeAlarm() && await nativeVibrate(level)) return true;
  try { return navigator.vibrate?.(VIBRATION_PATTERNS[level]) ?? false; } catch { return false; }
}

// 같은 조회 지역에서 단계가 바뀔 때만 한 번 울린다(새로고침·대피소 문구가 바뀌어도 다시 울리지 않는다).
// 위험(빨강) 진입은 전역 위험 알림(DangerAlarm)이 처음 열 때도 긴 진동을 울리므로 여기서는 건너뛴다(겹침 방지).
export function levelVibrationKey(scope: string, level: string | null | undefined) { return `${scope}|${level ?? ''}`; }
export function shouldVibrate(prevKey: string | null, scope: string, level: string | null | undefined) {
  if (!vibrationLevel(level ?? undefined) || level === '위험') return false;
  return prevKey !== levelVibrationKey(scope, level);
}
export function useLevelVibration(enabled: boolean, scope: string, level: string | null | undefined) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled) { last.current = null; return; }
    if (shouldVibrate(last.current, scope, level)) void vibrateLevel(vibrationLevel(level ?? undefined));
    last.current = levelVibrationKey(scope, level);
  }, [enabled, scope, level]);
}
