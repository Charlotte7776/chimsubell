// 11-24 사용자 요청: '실시간 지역'은 지금 호우특보(주의보·경보)가 있거나 침수 위험이 '주의' 이상인 곳만 보여 준다.
// 근거는 둘: ① 기상청 특보 현황(호우, 해제 제외) ② 전국 강수 60분 30mm 이상(기상청 '매우 강한 비' 용어 기준) 또는 조회해 본 지역의 보조지수 '주의' 이상.
// 특보 구역 이름("속초시평지", "신안군(흑산면제외)")은 앞의 시·군·구 이름으로 행정구역 대표 지점에 잇는다. 잇지 못한 구역은 뺀다.
import { canonicalProvince, queryRegions, splitDistrict, type NationalQueryRegion } from '../domain/nationalRegions';
import { observationIsCurrent, provinceShortName, type LiveWarning, type NationalObservation } from '../domain/nationalOverview';

export interface LiveAlertRegion { code: string; label: string; sub: string; lat: number; lng: number; reason: string; rank: number }
export const LIVE_ALERT_POLICY = { rainMm: 30, max: 8 } as const;
const LEVEL_RANK: Record<string, number> = { 위험: 3, 경계: 2, 주의: 1 };

// 11-24 2차 점검(운영 특보 91건 대조): 특보 상위 이름이 "전라남도"(옛 이름)·"고성군"(시·도 없음)으로 와서 강원 고성·경남 고성을 가를 수 없었고,
// "서울동남권"·"부산동부"·"제주도산지"·"흑산도.홍도" 같은 구역은 아예 잇지 못해 대도시·섬의 호우특보가 '실시간 지역'에서 빠졌다.
// → 기상청 특보구역 코드 앞자리로 시·도를 정하고(운영 자료로 확인: L102 강원, L105 전남, L106 전북, L107 경북, L109 제주, L101 서해5도),
//   대도시 권역은 그 시 전체(시·도 대표 지점)로, 섬 구역은 해당 시·군으로 잇는다.
const CODE_PROVINCES: Record<string, string[]> = {
  L101: ['서울특별시', '인천광역시', '경기도'], L102: ['강원특별자치도'], L103: ['충청북도'], L104: ['충청남도', '대전광역시', '세종특별자치시'],
  L105: ['전남광주통합특별시'], L106: ['전북특별자치도'], L107: ['경상북도', '대구광역시'], L108: ['경상남도', '부산광역시', '울산광역시'],
  L109: ['제주특별자치도'], L160: ['경상북도'],
};
const METRO: Array<[RegExp, string, string]> = [
  [/^서울/, '서울특별시', ''], [/^부산/, '부산광역시', ''], [/^대구/, '대구광역시', ''], [/^인천/, '인천광역시', ''], [/^대전/, '대전광역시', ''],
  [/^울산/, '울산광역시', ''], [/^세종/, '세종특별자치시', ''], [/^광주/, '전남광주통합특별시', ''], [/^제주도/, '제주특별자치도', ''],
];
const ISLANDS: Array<[RegExp, string, string]> = [
  [/흑산도|홍도/, '전남광주통합특별시', '신안군'], [/거문도|초도/, '전남광주통합특별시', '여수시'], [/울릉도|독도/, '경상북도', '울릉군'],
  [/서해5도|백령도|대청도|연평도/, '인천광역시', '옹진군'], [/추자도/, '제주특별자치도', '제주시'],
];
type WarningTarget = { region: NationalQueryRegion; label?: string };
// 시·군·구 이름(구가 있는 시는 시 이름)을 긴 것부터.
const DISTRICT_BASES = [...new Set(queryRegions.filter(r => r.district && !r.town).map(r => splitDistrict(r.district)[0]))].sort((a, b) => b.length - a.length);
const longestBase = (name: string) => DISTRICT_BASES.find(b => name.startsWith(b));
function warningRegions(w: LiveWarning): WarningTarget[] {
  const name = w.regionName, provinces = CODE_PROVINCES[(w.regionId ?? '').slice(0, 4)];
  for (const [re, p, d] of ISLANDS) if (re.test(name)) { const r = queryRegions.find(x => x.province === p && x.district === d && !x.town); return r ? [{ region: r, label: name }] : []; }
  // 11-24 검토: 짧게 끊는 정규식이 "양구군평지"를 "양구"로 잘랐다 → 목록의 시·군·구 이름 중 가장 긴 앞부분 일치.
  const base = longestBase(name) ?? longestBase(w.regionUpName);
  if (base) {
    const districts = queryRegions.filter(r => !r.town && r.district && (r.district === base || (/시$/.test(base) && r.district.startsWith(base) && /구$/.test(r.district))));
    // 시·도 정하기: ① 특보구역 코드 ② 상위 이름("경상북도 / 포항시") ③ 한 도에만 있는 이름(서울 중구·부산 중구 혼동 방지).
    const byCode = provinces ? districts.filter(r => provinces.includes(r.province)) : [];
    if (byCode.length) return byCode.map(region => ({ region }));
    const inProvince = districts.filter(r => r.province === canonicalProvince(w.regionUpName));
    if (inProvince.length) return inProvince.map(region => ({ region }));
    if (districts.length && new Set(districts.map(r => r.province)).size === 1) return districts.map(region => ({ region }));
  }
  for (const [re, p] of METRO) if (re.test(name)) { const r = queryRegions.find(x => x.province === p && !x.district); return r ? [{ region: r, label: name.replace(/^(서울|부산|대구|인천|대전|울산|세종|광주|제주도)/, '$1 ').trim() }] : []; }
  return [];
}
// 11-24 사용자 요청: 발효 중 특보를 시·도별로 나눠 보기. 이을 수 있으면 실제 시·도, 아니면 특보구역 코드의 권역.
const CODE_GROUP: Record<string, string> = { L101: '서울·인천·경기', L102: '강원', L103: '충북', L104: '충남·대전·세종', L105: '전남·광주', L106: '전북', L107: '경북·대구', L108: '경남·부산·울산', L109: '제주', L160: '경북' };
export function warningProvince(w: LiveWarning): string {
  const t = warningRegions(w)[0];
  if (t) return provinceShortName(t.region.province);
  return CODE_GROUP[(w.regionId ?? '').slice(0, 4)] ?? '기타';
}
// "포항시남구" → "포항시 남구", 광역·특별시의 구("동구") → "부산 동구".
const short = (r: NationalQueryRegion) => /(광역시|특별시)$/.test(r.province) && /구$/.test(r.district)
  ? `${provinceShortName(r.province)} ${r.district}` : r.district.replace(/^(.+?[시군])(.+구)$/, '$1 $2');

export function liveAlertRegions(warnings: readonly LiveWarning[], rows: readonly NationalObservation[], now = Date.now()): LiveAlertRegion[] {
  const out = new Map<string, { region: NationalQueryRegion; label?: string; reasons: { text: string; rank: number }[] }>();
  const put = (r: NationalQueryRegion, text: string, rank: number, label?: string) => {
    const key = `${r.province}|${r.district}|${label ?? ''}`;
    const item = out.get(key) ?? { region: r, label, reasons: [] };
    if (!item.reasons.some(x => x.text === text)) item.reasons.push({ text, rank });
    out.set(key, item);
  };
  for (const w of warnings) {
    if (w.sea || !w.kind.includes('호우') || /해제/.test(w.command)) continue;
    // 11-24 Codex 점검: 예비특보·아직 발효 전인 특보가 '호우주의보'로 보였다 → 발효된 것만.
    if (/예비/.test(`${w.level} ${w.command} ${w.kind}`)) continue;
    const eff = Date.parse(w.effectiveAt ?? '');
    if (Number.isFinite(eff) && eff > now + 5 * 60_000) continue;
    const warning = w.level.includes('경보');
    for (const t of warningRegions(w)) put(t.region, warning ? '호우경보' : '호우주의보', warning ? 20 : 10, t.region.district ? undefined : t.label);
  }
  for (const row of rows) {
    if (row.synthetic || !observationIsCurrent(row, now, false)) continue;
    const level = LEVEL_RANK[row.level] ?? 0, heavy = (row.rain ?? 0) >= LIVE_ALERT_POLICY.rainMm;
    if (!level && !heavy) continue;
    put(row.region, level ? `침수 ${row.level}` : `60분 ${Math.round(row.rain!)}mm`, level ? 4 + level : 3);
  }
  return [...out.values()].map(({ region: r, label, reasons }) => {
    const sorted = reasons.slice().sort((a, b) => b.rank - a.rank);
    return { code: r.code + (label ? ':' + label : ''), label: label ?? short(r), sub: label ? `${r.name} · 특보구역 ${label}` : r.name, lat: r.lat, lng: r.lng, reason: sorted.map(x => x.text).join(' · '), rank: sorted[0].rank };
  }).sort((a, b) => b.rank - a.rank || a.label.localeCompare(b.label, 'ko')).slice(0, LIVE_ALERT_POLICY.max);
}
