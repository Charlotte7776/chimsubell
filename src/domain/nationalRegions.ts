import catalog from '../data/nationalRegionIndex.json';
import townFixes from '../data/townPointFixes.json';
export type NationalQueryRegion = {code:string;province:string;district:string;town:string;name:string;nx:number;ny:number;lat:number;lng:number};
const builtRegions: NationalQueryRegion[] = catalog.rows.map(row=>{const [code,p,district,town,nx,ny,lat,lng]=row as [string,number,string,string,number,number,number,number];const province=catalog.provinces[p];return {code,province,district,town,name:[province,district,town].filter(Boolean).join(' '),nx,ny,lat,lng};});
// 11-24 전국 점검(운영 카카오 좌표→행정구역 256곳 대조): 아래 9곳은 원자료 대표 지점이 이웃 시·군·구 안에 있었다
// (옛 군청 자리: 옹진군청→미추홀구, 옛 신안군청→목포, 옛 완주군청→전주, 옛 울주군청→울산 남구 / 경계 근처: 동대문·광주 서구·부산 북구·대덕·청주 청원).
// 그 지역을 고르면 이웃 지역의 날씨 격자·대피소·도로 정보를 받게 되므로, 같은 목록의 그 시·군·구 안 읍·면·동 지점으로 바꾼다(운영 대조로 안쪽임을 확인).
export const REPRESENTATIVE_POINT_FIX: Record<string,string> = {'1123000000':'전농제2동','1224000000':'상무2동','1287000000':'압해읍','2632000000':'덕천제1동','2872000000':'영흥면','3023000000':'회덕동','3171000000':'청량읍','4311400000':'오근장동','5271000000':'용진읍'};
for (const r of builtRegions) {
  const town = REPRESENTATIVE_POINT_FIX[r.code]; if (!town || r.town) continue;
  const t = builtRegions.find(x => x.province === r.province && x.district === r.district && x.town === town);
  if (t) Object.assign(r, { lat: t.lat, lng: t.lng, nx: t.nx, ny: t.ny });
}
// 11-24 읍·면·동 3,565곳 운영 대조: 83곳의 원자료 지점이 다른 시·군·구 안(예: 구로 개봉3동→광명, 부여 양화면→익산) → 카카오 행정동 지점으로(같은 시·군·구 안 확인).
const TOWN_POINT_FIX = townFixes.points as unknown as Record<string, [number, number]>;
// 11-24 검토: 좌표만 바꾸고 날씨 격자(nx, ny)는 이웃 지역 것 그대로였다 → 기상청 격자 변환(server.ts toKmaGrid와 같은 식)으로 다시 계산.
export function kmaGrid(lat: number, lng: number) {
  const D = Math.PI / 180, re = 6371.00877 / 5, s1 = 30 * D, s2 = 60 * D, olon = 126 * D, olat = 38 * D;
  let sn = Math.tan(Math.PI * 0.25 + s2 * 0.5) / Math.tan(Math.PI * 0.25 + s1 * 0.5); sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + s1 * 0.5); sf = Math.pow(sf, sn) * Math.cos(s1) / sn;
  const ro = re * sf / Math.pow(Math.tan(Math.PI * 0.25 + olat * 0.5), sn), ra = re * sf / Math.pow(Math.tan(Math.PI * 0.25 + lat * D * 0.5), sn);
  let th = lng * D - olon; if (th > Math.PI) th -= 2 * Math.PI; if (th < -Math.PI) th += 2 * Math.PI; th *= sn;
  return { nx: Math.floor(ra * Math.sin(th) + 43 + 0.5), ny: Math.floor(ro - ra * Math.cos(th) + 136 + 0.5) };
}
for (const r of builtRegions) { const p = TOWN_POINT_FIX[r.code]; if (p && r.town) { r.lat = p[0]; r.lng = p[1]; Object.assign(r, kmaGrid(p[0], p[1])); } }
export const queryRegions: readonly NationalQueryRegion[] = builtRegions;
export const koreanNameOrder = (a:string,b:string) => a.localeCompare(b,'ko',{numeric:true});
// 11-01 가족 피드백: 시·도는 가나다순(강원 먼저) 대신 행정 표준 순서(특별·광역시 → 도)로 보여 준다.
export const PROVINCE_ORDER=['서울특별시','부산광역시','대구광역시','인천광역시','대전광역시','울산광역시','세종특별자치시','경기도','강원특별자치도','충청북도','충청남도','전북특별자치도','전남광주통합특별시','경상북도','경상남도','제주특별자치도'];
export const provinceOrder=(a:string,b:string)=>{const ia=PROVINCE_ORDER.indexOf(a),ib=PROVINCE_ORDER.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)||koreanNameOrder(a,b);};
export const regionProvinces = [...new Set(queryRegions.map(r => r.province))].sort(provinceOrder);
// 화면 표시용 읍·면·동 이름: '구포제1동' → '구포1동'. 원본 이름(재난문자 지역 대조 등)은 바꾸지 않는다.
export const townLabel=(town:string)=>town.replace(/제(\d+)(동|가)$/,'$1$2');
export function regionDistricts(province:string){return [...new Set(queryRegions.filter(r=>r.province===province).map(r=>r.district).filter(Boolean))].sort(koreanNameOrder);}
export function regionTowns(province:string,district:string){return queryRegions.filter(r=>r.province===province&&r.district===district).slice().sort((a,b)=>!a.town?-1:!b.town?1:koreanNameOrder(a.town,b.town));}
export const regionSource = {url: catalog.sourceUrl, sheet: catalog.sourceSheet, acquiredAt: catalog.acquiredAt};
const byCode = new Map(queryRegions.map(r => [r.code, r]));
export function queryRegion(code: unknown) { return typeof code === 'string' ? byCode.get(code) : undefined; }
// Exact representative-point identity only. Never nearest-point administrative or basin inference.
export function regionAtReference(point: {lat:number;lng:number}) {
  // 11-24: 대표 지점을 읍·면·동 지점으로 바꾼 9곳은 좌표가 겹친다 → 시·군·구를 먼저.
  const hits = queryRegions.filter(r => Math.abs(r.lat-point.lat)<1e-8 && Math.abs(r.lng-point.lng)<1e-8);
  return hits.find(r => !r.town) ?? hits[0];
}
// 11-01: 역지오코딩(카카오)이 실패했을 때 화면 표시용 근처 대표 지점. 행정경계·유역 판정이 아니며
// 라벨에 '근처'를 붙여 쓴다. regionAtReference(정확 일치)와 섞지 않는다.
export function nearestQueryRegion(point:{lat:number;lng:number}, maxKm=25) {
  if(!Number.isFinite(point.lat)||!Number.isFinite(point.lng))return undefined;
  const rad=(d:number)=>d*Math.PI/180;
  let best:NationalQueryRegion|undefined, bestKm=Infinity;
  for(const r of queryRegions){
    const dLat=rad(r.lat-point.lat),dLng=rad(r.lng-point.lng);
    const a=Math.sin(dLat/2)**2+Math.cos(rad(point.lat))*Math.cos(rad(r.lat))*Math.sin(dLng/2)**2;
    const km=2*6371*Math.asin(Math.sqrt(a));
    // 같은 거리면 읍면동보다 시군구 대표 지점을 우선한다.
    if(km<bestKm-1e-9||(Math.abs(km-bestKm)<1e-9&&best?.town&&!r.town)){bestKm=km;best=r;}
  }
  return best&&bestKm<=maxKm?{region:best,distanceKm:Math.round(bestKm*10)/10,label:[best.province,best.district].filter(Boolean).join(' ')}:undefined;
}
const aliases: Record<string,string> = {서울:'서울특별시',부산:'부산광역시',대구:'대구광역시',인천:'인천광역시',대전:'대전광역시',울산:'울산광역시',세종:'세종특별자치시',경기:'경기도',강원:'강원특별자치도',강원도:'강원특별자치도',충북:'충청북도',충남:'충청남도',경북:'경상북도',경남:'경상남도',전북:'전북특별자치도',전라북도:'전북특별자치도',제주:'제주특별자치도'};
export function canonicalProvince(name:string) { return aliases[name.trim()] ?? name.trim(); }
export function regionNameMatch(target:NationalQueryRegion, name:string):boolean {
  const parts=name.trim().replace(/\s+/g,' ').split(' ').filter(Boolean);
  if(!parts.length) return false;
  if(parts[0]==='전국') return parts.length===1 || parts[1]==='전체';
  // Do not invent a crosswalk for changed province codes/boundaries.
  if(canonicalProvince(parts[0])!==target.province)return false;
  if(parts.length===1||parts[1]==='전체')return true;
  const scope=regionScope(target);
  const named=parts.slice(1).flatMap(p=>p==='전체'?[p]:splitDistrict(p));
  for(let i=0;i<named.length;i++) {if(named[i]==='전체')return true;if(scope[i]!==named[i])return false;}
  return true;
}
// 11-24 Codex 점검: 목록은 "수원시장안구"(붙여 씀), 재난문자는 "수원시" 또는 "수원시 장안구"(띄어 씀)라 일치하지 않아 문자를 놓쳤다.
// 구가 있는 시는 [시, 구] 두 단계로 나눠 비교한다("창원시마산합포구" → 창원시 / 마산합포구).
export function splitDistrict(name:string):string[]{
  const m=/^([가-힣]+?시)([가-힣]+구)$/.exec(name);
  return m?[m[1],m[2]]:name?[name]:[];
}
export function regionScope(target:NationalQueryRegion){return [...splitDistrict(target.district),target.town].filter(Boolean);}
