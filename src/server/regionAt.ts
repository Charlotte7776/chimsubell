// 11-24 Codex 점검(재난문자 지역 누락): GPS 좌표를 '가장 가까운 대표 지점'으로 고르면 경계 근처에서 이웃 시·군·구 문자를 받는다.
// 카카오 좌표→행정구역(coord2regioncode)으로 실제 행정경계의 시·군·구를 찾는다. 실패하면 null(화면은 기존 '근처 대표 지점'으로 대체하고 '근처'라고 표시).
import { canonicalProvince, queryRegion, queryRegions, type NationalQueryRegion } from '../domain/nationalRegions';

export type KakaoRegionDoc = { region_type?: string; code?: string; region_1depth_name?: string; region_2depth_name?: string };
// 2026 통합 시·도: 카카오가 예전 이름을 돌려줘도 같은 시·도로 본다.
const MERGED: Record<string, string> = { 광주광역시: '전남광주통합특별시', 전라남도: '전남광주통합특별시', 전남: '전남광주통합특별시', 광주: '전남광주통합특별시' };
const squash = (s: string) => s.replace(/\s+/g, '');

export function regionFromKakao(docs: ReadonlyArray<KakaoRegionDoc>): NationalQueryRegion | undefined {
  const sorted = [...docs].sort((a, b) => (a.region_type === 'B' ? 0 : 1) - (b.region_type === 'B' ? 0 : 1));
  for (const d of sorted) {
    // 1) 행정코드 앞 5자리(시·군·구) + 00000
    const code = typeof d.code === 'string' && /^\d{10}$/.test(d.code) ? d.code.slice(0, 5) + '00000' : '';
    const byCode = code ? queryRegion(code) : undefined;
    if (byCode && byCode.district && !byCode.town) {
      // 코드 체계가 바뀐 시·도(통합 등)에서 엉뚱한 곳에 붙지 않게 이름도 맞는지 본다.
      if (!d.region_2depth_name || squash(d.region_2depth_name) === squash(byCode.district)) return byCode;
    }
    // 2) 시·도 + 시·군·구 이름(카카오 "수원시 장안구" ↔ 목록 "수원시장안구")
    const p1 = (d.region_1depth_name ?? '').trim(), p2 = squash(d.region_2depth_name ?? '');
    if (!p1) continue;
    const province = MERGED[p1] ?? canonicalProvince(p1);
    if (!p2) { const top = queryRegions.find(r => r.province === province && !r.district); if (top) return top; continue; }
    const hit = queryRegions.find(r => r.province === province && !r.town && squash(r.district) === p2);
    if (hit) return hit;
  }
  return undefined;
}

/* 좌표(소수 셋째 자리, 약 100m)별로 24시간 기억한다. 행정경계는 자주 바뀌지 않는다. */
export class RegionAt {
  private cache = new Map<string, { at: number; code: string | null }>();
  constructor(private lookup: (lat: number, lng: number) => Promise<KakaoRegionDoc[]>, private clock = Date.now) {}
  async resolve(lat: number, lng: number): Promise<NationalQueryRegion | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32 || lat > 39.5 || lng < 124 || lng > 132) return null;
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`, now = this.clock(), hit = this.cache.get(key);
    // 찾은 값은 24시간, 못 찾은 값(빈 응답)은 1시간만 기억한다.
    if (hit && now - hit.at < (hit.code ? 86_400_000 : 3_600_000)) return hit.code ? queryRegion(hit.code) ?? null : null;
    let region: NationalQueryRegion | undefined;
    try { region = regionFromKakao(await this.lookup(lat, lng)); } catch { return null; } // 실패는 기억하지 않는다(다음에 다시 묻는다).
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(key, { at: now, code: region?.code ?? null });
    return region ?? null;
  }
}
