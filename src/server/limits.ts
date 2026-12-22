import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

// Contains counts only: never persist client IPs, coordinates, keys or request URLs.
export const upstreamDailyLimits = {
  // location: 11-24 부하 시험에서 주소 이름 조회가 시민 약 3,000명에 멈췄다. 카카오 로컬 무료 한도(하루 10만) 안에서 3만으로.
  weather: 4000, river: 3000, location: 30000,
  // alerts: 11-01 전국 피드·홈·관제가 1분 캐시를 공유하므로 분당 1회 상한(하루 1,440) 안에서 운영. 종전 10은 시연 몇 번에 소진됐다.
  radar: 300, traffic: 800, shelter: 100, directions: 1000, alerts: 1500,
  // 11-01 전국 관제 상시 수집(기상청 API허브): 10분 주기 기준 하루 144회 + 여유.
  // 11-29 최근 12시간 강수(빈 시각 채우기, 실패 시각은 30분 보류)를 위해 aws 300→450.
  aws: 450, warning: 300, stations: 30,
};
export type Provider = keyof typeof upstreamDailyLimits;
type Ledger = { day: string; counts: Partial<Record<Provider, number>> };
const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

// 12-07 사용자 요청: 12/15 발표 뒤 현장 체험 날만 한도를 올린다(행사장 와이파이는 모두 한 IP로 보인다).
// 한국 시각 12/15 하루만 적용되고, 지나면 코드 수정 없이 원래 한도로 돌아간다.
export const EVENT_DAY = '2026-12-15';
export const eventDay = (now = Date.now()) => kstDay(now) === EVENT_DAY;
export const eventLimit = (normal: number, event: number, now = Date.now()) => eventDay(now) ? event : normal;

export class DailyBudget {
  private serial: Promise<void> = Promise.resolve();
  private ledger?: Ledger;
  constructor(private path: string, private limits = upstreamDailyLimits, private clock = Date.now) {}
  reserve(provider: Provider): Promise<void> {
    const operation = this.serial.then(async () => {
      try {
        if (!this.ledger) {
          try {
            const data = JSON.parse(await readFile(this.path, 'utf8'));
            if (typeof data.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.day) ||
              !Number.isFinite(Date.parse(data.day+'T00:00:00Z')) || new Date(data.day+'T00:00:00Z').toISOString().slice(0,10)!==data.day ||
              !data.counts || typeof data.counts !== 'object' || Array.isArray(data.counts)) throw new Error('invalid');
            for (const name of Object.keys(this.limits) as Provider[]) {
              const count = data.counts[name] ?? 0;
              if (!Number.isSafeInteger(count) || count < 0) throw new Error('invalid');
            }
            this.ledger = data;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            this.ledger = { day: kstDay(this.clock()), counts: {} };
          }
        }
        const day = kstDay(this.clock());
        // Clock rollback must not reset already-used allowance into a prior day.
        if(this.ledger.day>day)throw new Error('invalid');
        const counts = this.ledger.day === day ? { ...this.ledger.counts } : {};
        const count = counts[provider] ?? 0;
        if (count >= this.limits[provider]) throw new Error('daily-cap');
        counts[provider] = count + 1;
        const next: Ledger = { day, counts };
        await mkdir(dirname(this.path), { recursive: true });
        await writeFile(this.path + '.tmp', JSON.stringify(next), { mode: 0o600 });
        await rename(this.path + '.tmp', this.path);
        this.ledger = next;
      } catch (error) {
        throw new Error(error instanceof Error && error.message === 'daily-cap'
          ? '시연 서버의 제공기관 일일 호출 제한에 도달했습니다. 새 자료 수신이 보류됩니다.'
          : '호출량 기록을 확인할 수 없어 외부 API 호출을 보류합니다.');
      }
    });
    this.serial = operation.catch(() => {});
    return operation;
  }
}

export class RequestWindow {
  private windows = new Map<string, { expires: number; count: number }>();
  // 기억할 접속 주소 수. 시연 서버는 5,000이었고 11-24 부하 시험 후 운영은 server.ts에서 5만으로 쓴다.
  constructor(private maxKeys = 5000) {}
  allow(key: string, limit: number, now = Date.now()): boolean {
    let bucket = this.windows.get(key);
    if (bucket && bucket.expires <= now) { this.windows.delete(key); bucket = undefined; }
    if (!bucket) {
      if (this.windows.size >= this.maxKeys) {
        for (const [name, item] of this.windows) if (item.expires <= now) this.windows.delete(name);
        if (this.windows.size >= this.maxKeys) return false;
      }
      bucket = { expires: now + 60_000, count: 0 };
      this.windows.set(key, bucket);
    }
    if (bucket.count >= limit) return false;
    bucket.count++;
    return true;
  }
}
