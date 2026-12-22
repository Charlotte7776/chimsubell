// 11-24 부하 시험: 시민 좌표마다 기상청·카카오를 새로 불러 하루 상한(기상청 4,000회)에 약 2,000명에서 닿았다.
// 같은 5km 기상청 격자·같은 약 100m 주소는 결과가 같으므로 정해진 시간 동안 함께 쓴다.
// 성공한 값만 담고, 실패는 담지 않는다(다음 요청이 다시 시도). 동시에 들어온 같은 요청은 한 번만 부른다.
export class SharedCache<T> {
  private items = new Map<string, { at: number; value: T }>();
  private pending = new Map<string, Promise<T>>();
  constructor(private ttlMs: number, private maxEntries: number, private clock = Date.now) {}
  // fresh: 값 자체가 낡았는지 따로 묻는다(12-09: 예보 대상 시각이 지난 날씨는 10분을 기다리지 않고 다시 받는다).
  async get(key: string, load: () => Promise<T>, fresh?: (value: T, now: number) => boolean): Promise<T> {
    const hit = this.items.get(key);
    if (hit && this.clock() - hit.at < this.ttlMs && (!fresh || fresh(hit.value, this.clock()))) return hit.value;
    if (hit) this.items.delete(key);
    const running = this.pending.get(key);
    if (running) return running;
    const task = load().then(value => {
      if (this.items.size >= this.maxEntries) this.items.delete(this.items.keys().next().value!);
      this.items.set(key, { at: this.clock(), value });
      return value;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
  get size() { return this.items.size; }
}
export const SHARED_CACHE_POLICY = { weatherTtlMs: 10 * 60_000, weatherMax: 4000, addressTtlMs: 24 * 3600_000, addressMax: 20_000, addressDecimals: 3 } as const;
/** 약 100m 단위 주소 묶음 키(위도 0.001° ≈ 111m). */
export const addressKey = (lat: number, lng: number) => `${lat.toFixed(SHARED_CACHE_POLICY.addressDecimals)},${lng.toFixed(SHARED_CACHE_POLICY.addressDecimals)}`;
