// Public query presets, never device GPS coordinates or verified pilot areas.
// Jeonju is an approximate city-hall-area query point, not an entrance location.
export const QUERY_LOCATION_PRESETS = {
  geoje: { label: '거제시', name: '거제시 고현 일대', lat: 34.8806, lng: 128.6211 },
  jeonju: { label: '전주시', name: '전주시청 일대 기준 조회 지점', lat: 35.8242, lng: 127.1480 },
  cheongju: { label: '청주시', name: '청주시 기본 조회 지점', lat: 36.6424, lng: 127.489 },
  cheonan: { label: '천안시', name: '천안시 기본 조회 지점', lat: 36.8151, lng: 127.1139 },
} as const;
// Three shortcuts only; every region remains available in the nationwide picker.
export const QUICK_QUERY_LOCATIONS = [QUERY_LOCATION_PRESETS.geoje,QUERY_LOCATION_PRESETS.jeonju,QUERY_LOCATION_PRESETS.cheongju];
