import type { LiveRoute } from '../types';

// Presentation only: never promotes unknown/expired results to an accepted path.
export function routePresentation(route: Pick<LiveRoute, 'status' | 'message'>, expired = false) {
  if (expired) return { title: '경로 재확인 필요', tone: 'caution', usable: false };
  if (route.status === 'candidate') return { title: '조건부 경로 후보', tone: 'good', usable: true };
  if (route.status === 'blocked') return { title: '검사한 경로 후보 제외', tone: 'blocked', usable: false };
  if (route.status === 'unavailable') return { title: '경로 후보를 구할 수 없음', tone: 'caution', usable: false };
  return { title: '자료 미확인 · 안내 보류', tone: 'caution', usable: false };
}
