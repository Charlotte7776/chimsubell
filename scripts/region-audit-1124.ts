// 11-24 전국 시·군·구 연결 점검: 이름 분해, 재난문자 지역 일치, 운영 좌표→행정구역 대조, 주소 기반 지역 찾기.
import { queryRegions, splitDistrict, regionScope, regionDistricts, regionProvinces } from '../src/domain/nationalRegions';
import { alertRegionMatch } from '../src/server/officialAlerts';
import { overviewRegion } from '../src/domain/nationalOverview';

const districts = queryRegions.filter(r => r.district && !r.town);
const out: string[] = [];
const say = (s: string) => { out.push(s); console.log(s); };
say(`시·도 ${regionProvinces.length}, 시·군·구 ${districts.length}, 읍·면·동 ${queryRegions.filter(r => r.town).length}`);

// 1) 이름 분해
const splits = districts.filter(r => splitDistrict(r.district).length === 2);
say(`구가 있는 시로 나뉜 곳 ${splits.length}: ${splits.map(r => r.district).join(', ')}`);
const odd = districts.filter(r => /시.+구$/.test(r.district) && splitDistrict(r.district).length !== 2);
if (odd.length) say(`!! 나뉘지 않은 시+구: ${odd.map(r => r.name).join(', ')}`);

// 2) 재난문자 지역 일치: 자기 이름(띄어 쓴 형태)·시 전체는 일치, 형제 구·다른 시도는 불일치
let alertErr = 0;
for (const r of districts) {
  const spaced = [r.province, ...splitDistrict(r.district)].join(' ');
  const city = splitDistrict(r.district)[0];
  const checks: [string, boolean][] = [[spaced, true], [`${r.province} ${r.district}`, true], [`${r.province} 전체`, true], [`${r.province} ${city}`, true]];
  for (const s of districts) if (s !== r && s.province === r.province) checks.push([[s.province, ...splitDistrict(s.district)].join(' '), splitDistrict(s.district).length === 2 && splitDistrict(r.district).length === 1 && splitDistrict(s.district)[0] === r.district]);
  for (const s of districts) if (s.province !== r.province && s.district === r.district) checks.push([`${s.province} ${s.district}`, false]);
  for (const [msg, want] of checks) if (alertRegionMatch(r, msg) !== want) { alertErr++; if (alertErr < 30) say(`!! 문자 일치 오류: ${r.name} ← "${msg}" 기대 ${want}`); }
  for (const t of queryRegions.filter(x => x.town && x.province === r.province && x.district === r.district).slice(0, 3))
    if (!alertRegionMatch(t, spaced) || !alertRegionMatch(t, `${r.province} ${city}`)) { alertErr++; say(`!! 동 단위 문자 일치 오류: ${t.name}`); }
}
say(`재난문자 지역 일치 오류 ${alertErr}건`);

// 3) 주소 → 지역(overviewRegion): 카카오 주소 형태 "경기 수원시 장안구 ..."
let addrErr = 0;
for (const r of districts) {
  const addr = `${r.province} ${splitDistrict(r.district).join(' ')} 어떤로 1`;
  const got = overviewRegion({ lat: 0, lng: 0, address: addr });
  if (got?.code !== r.code) { addrErr++; if (addrErr < 15) say(`!! 주소→지역 실패: "${addr}" → ${got?.name ?? '없음'}`); }
}
say(`주소→지역 실패 ${addrErr}건`);

// 4) 운영 좌표→행정구역 대조(대표 지점이 그 시·군·구 안에 있는지)
const base = process.argv[2];
if (base) {
  let bad = 0, fail = 0;
  for (const r of districts) {
    let v: { code: string | null; name: string | null } = { code: null, name: null };
    for (let i = 0; i < 4 && !v.code; i++) {
      try { v = await (await fetch(`${base}/api/region-at?lat=${r.lat}&lng=${r.lng}`)).json() as typeof v; } catch { /* 다시 */ }
      await new Promise(res => setTimeout(res, v.code ? 700 : 3000));
    }
    if (!v.code) { fail++; say(`?? 행정구역 못 찾음: ${r.name} (${r.lat},${r.lng})`); }
    else if (v.code !== r.code) { bad++; say(`!! 대표 지점 불일치: ${r.name}(${r.code}) → ${v.name}(${v.code})`); }
  }
  say(`운영 대조: 불일치 ${bad}, 못 찾음 ${fail} / ${districts.length}`);
}
void regionScope; void regionDistricts;
