// 12-09 실측: 14:56에 받은 예보의 '다음 1시간'이 15:00이라, 15:00이 지나면 새 자료가 올 때까지(최대 10여 분)
// 홈에 '예보 미확인'이 떴다. 같은 발표의 시간별 예보(hourly)에 16:00 값이 이미 있으므로,
// 대상 시각이 지나면 같은 발표의 다음 시각 값으로 넘긴다. 발표 시각·출처는 그대로 두고 값을 지어내지 않는다.
import type { LiveWeather } from '../types';

const ms = (v: string | null | undefined) => (typeof v === 'string' ? Date.parse(v) : NaN);

export function rollForecast<T extends LiveWeather | undefined | null>(weather: T, now = Date.now()): T {
  if (!weather || !weather.ok) return weather;
  const target = ms(weather.forecastAt);
  if (!Number.isFinite(target) || target > now) return weather;
  const issued = ms(weather.forecastIssuedAt);
  const next = (weather.hourly ?? []).find(h => {
    const t = ms(h.at);
    return Number.isFinite(t) && t > now && t <= now + 65 * 60_000 && (!Number.isFinite(issued) || t > issued);
  });
  if (!next || next.rainfall === null || !Number.isFinite(next.rainfall)) return weather;
  return { ...weather, forecastAt: next.at, expectedRainfall1h: next.rainfall, forecastAmount: next.amount } as T;
}

/** 다음으로 예보 대상 시각이 지나는 때(ms). 없으면 null. */
export function nextForecastBoundary(weather: LiveWeather | undefined | null, now = Date.now()): number | null {
  if (!weather?.ok) return null;
  const t = ms(weather.forecastAt);
  return Number.isFinite(t) && t > now && t - now < 3 * 3600_000 ? t : null;
}
