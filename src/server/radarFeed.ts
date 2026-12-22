import type { LiveRadar } from '../types';
import { usableRadar } from '../domain/radar';
import { ProviderFailure, safeDiagnostic, type ProviderDiagnostic } from './providerDiagnostics';

export const RADAR_RECOVERY_POLICY = {
  maxRetries: 1, retryDelayMs: 1000, minRetryWindowMs: 1000,
  attemptTimeoutMs: 40000, totalRequestWindowMs: 42000,
  successCacheMs: 10 * 60_000, failureCacheMs: 2 * 60_000,
} as const;

type Reading = Omit<LiveRadar, 'ok'> & { diagnostics: ProviderDiagnostic[] };
type Cache = { value: LiveRadar; storedAt: number; expires: number };

// One global reader: simultaneous app/web requests share attempts and cooldown.
// Every actual attempt still passes through DiagnosticClient's daily reservation.
export class RadarFeed {
  private lastValid?: LiveRadar;
  private cache?: Cache;
  private inFlight?: Promise<LiveRadar>;
  constructor(private reader: (timeoutMs: number) => Promise<Reading>, private options: {
    clock?: () => number; sleep?: (ms: number) => Promise<void>;
  } = {}) {}
  private now() { return (this.options.clock ?? Date.now)(); }
  private select(value: LiveRadar, now: number): LiveRadar {
    if (this.lastValid && !usableRadar(this.lastValid, now)) this.lastValid = undefined;
    if (usableRadar(value, now)) return structuredClone(value);
    if (this.lastValid) return structuredClone({ ...this.lastValid,
      usingLastValid: true, latestAttemptOk: false, lastAttemptAt: value.lastAttemptAt,
      retryCount: value.retryCount, diagnostics: value.diagnostics, refreshAttempts: value.refreshAttempts,
      message: '갱신에 실패해 유효시간 안의 이전 정상자료를 표시합니다. 원래 자료 시각을 확인하세요.',
    });
    return structuredClone(value);
  }
  read(): Promise<LiveRadar> {
    const now = this.now(), cache = this.cache;
    if (cache && now >= cache.storedAt && now < cache.expires &&
      (!(cache.value.ok && cache.value.dataAvailable) || usableRadar(cache.value, now))) {
      return Promise.resolve(this.select(cache.value, now));
    }
    if (this.inFlight) return this.inFlight;
    const run = this.refresh(); this.inFlight = run;
    void run.finally(() => { if (this.inFlight === run) this.inFlight = undefined; }).catch(() => {});
    return run;
  }
  private async refresh(): Promise<LiveRadar> {
    const started = this.now(), attempts: ProviderDiagnostic[] = [];
    let retryCount = 0, value: LiveRadar;
    const remember = (diagnostics: ProviderDiagnostic[] = []) => {
      for (const d of diagnostics) { const safe = safeDiagnostic(d); if (safe) attempts.push(safe); }
    };
    for (;;) {
      const remaining = RADAR_RECOVERY_POLICY.totalRequestWindowMs - (this.now() - started);
      try {
        const result = await this.reader(Math.max(1, Math.min(RADAR_RECOVERY_POLICY.attemptTimeoutMs, remaining)));
        remember(result.diagnostics);
        // A successful retry exposes its final diagnostic as the current result;
        // preceding failures remain explicit in refreshAttempts and the journal.
        value = { ...result, ok: true }; break;
      } catch (error) {
        const d = error instanceof ProviderFailure ? safeDiagnostic(error.diagnostic) : undefined;
        if (d) remember([d]);
        const available = RADAR_RECOVERY_POLICY.totalRequestWindowMs - (this.now() - started);
        if (d?.code === 'http_error' && d.httpStatus === 504 && retryCount < RADAR_RECOVERY_POLICY.maxRetries &&
          available >= RADAR_RECOVERY_POLICY.retryDelayMs + RADAR_RECOVERY_POLICY.minRetryWindowMs) {
          await (this.options.sleep ?? (ms => new Promise<void>(done => setTimeout(done, ms))))(RADAR_RECOVERY_POLICY.retryDelayMs);
          // Recheck after the delay: a busy event loop must not start a late retry.
          if (this.now() >= started && this.now() - started <= RADAR_RECOVERY_POLICY.totalRequestWindowMs - RADAR_RECOVERY_POLICY.minRetryWindowMs) {
            retryCount++; continue;
          }
        }
        value = { ok: false, dataAvailable: false, message: '레이더 갱신에 실패했습니다. 최신 자료는 미확인입니다.', diagnostics: d ? [d] : [] }; break;
      }
    }
    const now = this.now();
    value = { ...value, usingLastValid: false,
      lastAttemptAt: new Date(now).toISOString(), retryCount, refreshAttempts: attempts };
    const valid = usableRadar(value, now);
    value.latestAttemptOk = valid;
    if (valid) this.lastValid = structuredClone(value);
    this.cache = { value: structuredClone(value), storedAt: now,
      expires: now + (valid ? RADAR_RECOVERY_POLICY.successCacheMs : RADAR_RECOVERY_POLICY.failureCacheMs) };
    return this.select(value, now);
  }
}
