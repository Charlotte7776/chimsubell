import type { Shelter } from '../types';

// Opening-state copy only. Registered capacity is not available space.
export function facilityStatusLabel(status: Shelter['status']) {
  return status === '운영정보 미제공' ? '개방 미확인' : status;
}
// 11-12 시설 전화번호가 없으면 시·군·구청 대표번호를 카카오맵 검색으로 찾게 한다(번호를 앱이 지어내지 않음).
// 11-24 전국 점검: 구가 있는 시는 "수원시장안구청"처럼 없는 기관 이름이 나왔다 → "수원시 장안구청".
export function districtOffice(s:{district?:string;address?:string}){
  const w=s.address?.trim().split(/\s+/)??[];
  const raw=(s.district||(/시$/.test(w[1]??'')&&/구$/.test(w[2]??'')?w[1]+w[2]:w[1])||'').trim();
  const m=/^([가-힣]+?시)([가-힣]+구)$/.exec(raw);
  if(m)return `${m[1]} ${m[2]}청`;
  return /^[가-힣]{1,10}(시|군|구)$/.test(raw)?raw+'청':'';
}
export const officeSearchUrl=(office:string)=>'https://map.kakao.com/link/search/'+encodeURIComponent(office);
