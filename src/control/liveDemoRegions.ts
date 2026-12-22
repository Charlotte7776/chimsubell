// 11-11 다른 지역 실시간 시연 흐름(관제 웹 전용). 과거 재현 5개 사례 지역과 거제를 '지금 실시간'으로 바로 연다.
// 좌표는 행정안전부 행정구역 대표 지점(nationalRegions 카탈로그)이며 사고 지점이 아니다. 시민 앱 프리셋은 바꾸지 않는다.
import {queryRegion,queryRegions,type NationalQueryRegion} from '../domain/nationalRegions';
import {QUERY_LOCATION_PRESETS} from '../domain/queryLocations';

export interface LiveDemoRegion{id:string;label:string;sub:string;lat:number;lng:number;code?:string;replayEvent?:string;lesson:string}
const byName=(province:string,district:string,town='')=>queryRegions.find(r=>r.province===province&&r.district===district&&r.town===town);
const pick=(r:NationalQueryRegion|undefined):{lat:number;lng:number;code?:string}|null=>r?{lat:r.lat,lng:r.lng,code:r.code}:null;
const RAW:ReadonlyArray<{id:string;label:string;sub:string;region:ReturnType<typeof pick>;replayEvent?:string;lesson:string}>=[
 {id:'geoje',label:'거제 고현',sub:'기본 시연 지역',region:{lat:QUERY_LOCATION_PRESETS.geoje.lat,lng:QUERY_LOCATION_PRESETS.geoje.lng},lesson:'독봉교 수위·고현 지하차도·시민 제보 흐름'},
 {id:'osong',label:'청주 오송',sub:'충북 청주시 흥덕구 오송읍',region:pick(queryRegion('4311325000')),replayEvent:'osong-2023',lesson:'2023 궁평2지하차도: 하천 수위 → 지하차도 통제'},
 {id:'choryang',label:'부산 초량',sub:'부산 동구 초량제1동',region:pick(queryRegion('2617051000')),replayEvent:'choryang-2020',lesson:'2020 초량 제1지하차도: 시간당 강수 → 진입 통제'},
 {id:'pohang',label:'포항 남구',sub:'경북 포항시 남구',region:pick(byName('경상북도','포항시남구')),replayEvent:'pohang-2022',lesson:'2022 힌남노: 하천 범람 → 지하주차장 이동 자제'},
 {id:'gwanak',label:'서울 관악',sub:'서울 관악구',region:pick(queryRegion('1162000000')),replayEvent:'seoul-2022',lesson:'2022 신림동 반지하: 도시 호우 → 저지대 주거'},
 {id:'seocho',label:'서울 서초',sub:'서울 서초구',region:pick(byName('서울특별시','서초구')),replayEvent:'umyeonsan-2011',lesson:'2011 우면산(참고): 도시 호우 산사태'},
];
export const LIVE_DEMO_REGIONS:LiveDemoRegion[]=RAW.flatMap(r=>r.region?[{id:r.id,label:r.label,sub:r.sub,...r.region,replayEvent:r.replayEvent,lesson:r.lesson}]:[]);
export const liveDemoRegion=(id:string|null)=>LIVE_DEMO_REGIONS.find(r=>r.id===id)??null;
// 시연 순서(발표 대본과 같은 순서).
export const LIVE_DEMO_STEPS=['전국 강수','지역 열기','지역 상황판','위험 판단 근거','사건 대응 보드'] as const;
