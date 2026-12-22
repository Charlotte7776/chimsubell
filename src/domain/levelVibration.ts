// 11-21 장애인 모드 진동 구분: 화면을 보지 못해도 위험 단계를 알 수 있게 한다.
// 낮음 = 짧게 1번, 주의 = 짧게 2번, 위험·경계 = 길게 3번. 판단 보류는 울리지 않는다(정보 없음을 '낮음'으로 오해하지 않게).
// 앱(0.3.5+)은 같은 무늬를 안드로이드 진동으로 울리고, 브라우저는 navigator.vibrate 로 울린다(아이폰·PC는 진동 없음).
export type VibrationLevel = 'low' | 'caution' | 'danger';
export const VIBRATION_PATTERNS: Record<VibrationLevel, number[]> = {
  low: [250],
  caution: [250, 250, 250],
  danger: [900, 350, 900, 350, 900],
};
export function vibrationLevel(level: string | undefined | null): VibrationLevel | null {
  if (level === '위험' || level === '경계') return 'danger';
  if (level === '주의') return 'caution';
  if (level === '낮음') return 'low';
  return null;
}
export const VIBRATION_LABEL: Record<VibrationLevel, string> = { low: '짧게 1번', caution: '짧게 2번', danger: '길게 3번' };
