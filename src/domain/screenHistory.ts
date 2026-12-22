export type ScreenType = 'onboarding' | 'home' | 'map' | 'route' | 'nav' | 'driver' | 'shelter' | 'alert' | 'report' | 'more';
export const SCREENS: ScreenType[] = ['onboarding', 'home', 'map', 'route', 'nav', 'driver', 'shelter', 'alert', 'report', 'more'];

// 11-26 Codex P2: 'alert'는 그릴 화면이 없어 ?screen=alert로 열면 본문이 비었다. 주소로 여는 화면에서는 뺀다(홈으로).
export const URL_SCREENS: ScreenType[] = SCREENS.filter(s => s !== 'alert');

export function screenFromUrl(href: string): ScreenType {
  const value = new URL(href).searchParams.get('screen') as ScreenType | null;
  return value && URL_SCREENS.includes(value) ? value : 'home';
}

/** History contains screen IDs only, never a GPS position, route, or API key. */
export function urlForScreen(href: string, screen: ScreenType): string {
  if (!SCREENS.includes(screen)) throw new Error('Unknown RainPath screen');
  const url = new URL(href);
  if (screen === 'home') url.searchParams.delete('screen');
  else url.searchParams.set('screen', screen);
  return url.href;
}

export function recordScreenNavigation(
  href: string,
  screen: ScreenType,
  push: (data: { rainpathScreen: ScreenType }, title: string, url: string) => void,
): boolean {
  const next = urlForScreen(href, screen);
  if (next === href) return false;
  push({ rainpathScreen: screen }, '', next);
  return true;
}
