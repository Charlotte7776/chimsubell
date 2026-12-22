import type { ScreenType } from './screenHistory';

// A real reduced-function experience, including bookmarked/Back destinations.
export const SENIOR_SCREENS: readonly ScreenType[] = ['home', 'map', 'shelter'];
// These are steps reached from a selected facility, not additional main menus.
export const SENIOR_ROUTE_SCREENS: readonly ScreenType[] = ['route', 'nav', 'report'];
export function seniorScreen(screen: ScreenType): ScreenType {
  return SENIOR_SCREENS.includes(screen) || SENIOR_ROUTE_SCREENS.includes(screen) ? screen : 'home';
}
