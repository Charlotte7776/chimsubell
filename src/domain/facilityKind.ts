// Name-based pictogram only. Never used to infer opening, capacity or safety.
// 11-24 사용자 요청: 초등학교·경로당·회관 등 시설 종류에 맞는 그림. 전국 15,911곳 이름 분포 기준
// (초등 3,971 · 경로당 3,606 · 회관 2,605 · 중·고 2,207 · 행정 964 · 숙박 426 · 체육 386 · 종교 250 · 복지관 183 …).
export type FacilityKind = 'gym' | 'civic' | 'school' | 'university' | 'kids' | 'elderly' | 'community' | 'welfare' | 'religious' | 'lodging' | 'library' | 'training' | 'apartment' | 'building';
export function facilityKind(name: string): { kind: FacilityKind; label: string } {
  if (/체육관|체육센터|스포츠|운동장|다목적구장/.test(name)) return { kind: 'gym', label: '체육시설' };
  if (/행정복지|주민센터|동사무소|읍사무소|면사무소|시청|군청|구청|출장소/.test(name)) return { kind: 'civic', label: '행정시설' };
  if (/대학교|대학$|캠퍼스/.test(name)) return { kind: 'university', label: '대학교' };
  if (/유치원|어린이집/.test(name)) return { kind: 'kids', label: '유치원·어린이집' };
  if (/학교|초등|중학|고등/.test(name)) return { kind: 'school', label: '학교' };
  if (/경로당|노인정|노인회관|노인정/.test(name)) return { kind: 'elderly', label: '경로당' };
  if (/복지관|장애인|복지센터|요양/.test(name)) return { kind: 'welfare', label: '복지시설' };
  if (/교회|성당|사찰|교당|수녀원|법당|선원/.test(name)) return { kind: 'religious', label: '종교시설' };
  if (/호텔|모텔|숙박|리조트|펜션|콘도|여관|게스트하우스/.test(name)) return { kind: 'lodging', label: '숙박시설' };
  if (/도서관/.test(name)) return { kind: 'library', label: '도서관' };
  if (/연수원|수련원|수련관|청소년|야영/.test(name)) return { kind: 'training', label: '수련·연수시설' };
  if (/아파트/.test(name)) return { kind: 'apartment', label: '아파트' };
  if (/마을회관|회관|문화센터|문화회관|커뮤니티/.test(name)) return { kind: 'community', label: '마을회관·문화시설' };
  return { kind: 'building', label: '등록시설' };
}
