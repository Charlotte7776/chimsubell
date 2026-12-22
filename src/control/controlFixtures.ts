import {scenarioData} from '../domain/demo';
import {assessRisk} from '../domain/risk';
import {queryRegions} from '../domain/nationalRegions';
import type {NationalObservation} from '../domain/nationalOverview';
import type {DemoState,LiveRiver,MockData} from '../types';

// 11-29 사용자 요청: 관제 데이터 모드의 '가상' 4종을 실제 사례로. 모두 2026년 8월 거제 집중호우의 실제 시점이다.
// 강수 = 기상청 ASOS 거제(294) 정시 1시간 강수, '다음 1시간' = 그 시점에는 예보였지만 여기서는 실제로 내린 다음 1시간 관측값,
// 수위 = 고현천 독봉교(홍수통제소 10분 관측, 기준 관심 2·주의 2.4·경계 2.7·심각 3.07m), 위험 구간 = 실제 재난문자의 장소·문장.
// 근거: 04_데이터_가공/기상청_ASOS_거제294_강수, 거제_사건시간표_2026-08(timeline_rows), geoje-replay.v1.json.
// 시민 제보·CCTV·대피소 운영 상태는 당시 기록이 없어 여전히 시연(가상)이다. 실제 사례가 없는 다른 지역 시연값은 지웠다.
export const CONTROL_SCENARIOS:DemoState[]=['평상시','호우주의보','침수위험','도로 통제','대피경로 재탐색'];
export const CONTROL_REGIONS=[{id:'geoje',province:'경상남도',district:'거제시',label:'거제시'}] as const;
export type ControlRegionId=typeof CONTROL_REGIONS[number]['id'];
export const REAL_CASE_NAME='2026년 8월 거제 집중호우';
type CaseZone={id:string;type:'침수'|'통제'|'지하차도';name:string;lat:number;lng:number;severity:'warning'|'blocked';sentAt:string;sender:string;text:string};
type CaseMoment={at:string;stage:string;rain:number;next:number;river:number;riverStatus:'안전'|'관심'|'주의'|'경계'|'위험';warning:string;alert:{sentAt:string;sender:string;text:string};zones:CaseZone[]};
const Z={
 dokbong:{id:'dokbong',type:'침수',name:'고현천 독봉교',lat:34.87722,lng:128.63333,severity:'warning',sentAt:'2026-08-17T01:05:46+09:00',sender:'낙동강홍수통제소',text:'오늘 01:00 고현천 거제시(독봉교)지점 심각단계. 하천범람에 대비 바랍니다.'},
 sangdong:{id:'sangdong',type:'통제',name:'상동동 교차로',lat:34.86611,lng:128.64045,severity:'blocked',sentAt:'2026-08-17T02:22:56+09:00',sender:'거제시',text:'안전이 회복될 때까지 출입 금지(상동동 교차로·중곡로터리~보건소·수양동 하나로마트 앞·장평디큐브 앞·고현반다비 앞 교차로)'},
 suyang:{id:'suyang',type:'통제',name:'수양동 하나로마트 앞',lat:34.89089,lng:128.63978,severity:'blocked',sentAt:'2026-08-17T02:22:56+09:00',sender:'거제시',text:'안전이 회복될 때까지 출입 금지'},
 dcube:{id:'dcube',type:'통제',name:'장평디큐브 앞',lat:34.89107,lng:128.61648,severity:'blocked',sentAt:'2026-08-17T02:22:56+09:00',sender:'거제시',text:'안전이 회복될 때까지 출입 금지'},
 bandabi:{id:'bandabi',type:'통제',name:'고현반다비 앞 교차로',lat:34.88236,lng:128.62047,severity:'blocked',sentAt:'2026-08-17T02:22:56+09:00',sender:'거제시',text:'안전이 회복될 때까지 출입 금지'},
 gohyeon:{id:'gohyeon',type:'통제',name:'고현천 일원',lat:34.88461,lng:128.62804,severity:'blocked',sentAt:'2026-08-17T02:44:00+09:00',sender:'거제시',text:'고현천 수위상승에 따라 고현천 일원 차량 및 보행자 통행을 금지합니다.'},
 suwolxi:{id:'suwolxi',type:'침수',name:'수월자이 정문',lat:34.89234,lng:128.64337,severity:'blocked',sentAt:'2026-08-17T03:01:00+09:00',sender:'거제시',text:'수월자이 정문쪽 침수로 인해 차량 통행을 제한합니다.'},
 suwolcheon:{id:'suwolcheon',type:'침수',name:'수월천',lat:34.87836,lng:128.65243,severity:'blocked',sentAt:'2026-08-17T04:03:00+09:00',sender:'거제시',text:'수월천·고현천 수위 상승으로 일부 범람이 발생하고 있습니다. 하천주변지역 접근 금지.'},
} satisfies Record<string,CaseZone>;
export const REAL_CASE_MOMENTS:Record<'호우주의보'|'침수위험'|'도로 통제'|'대피경로 재탐색',CaseMoment>={
 '호우주의보':{at:'2026-08-16T13:00:00+09:00',stage:'호우주의보 발효 중 (04:30 발표, 14:00 경보 전)',rain:7.2,next:19.2,river:1.58,riverStatus:'안전',warning:'호우주의보',
  alert:{sentAt:'2026-08-16T08:37:15+09:00',sender:'거제시',text:'현재 호우주의보 발효중입니다. 많은 비가 예상되므로 하천, 해안가, 급경사지 등 위험지역 접근금지 및 외출자제 등 안전에 유의하시기 바랍니다.'},zones:[]},
 '침수위험':{at:'2026-08-17T01:10:00+09:00',stage:'호우경보 · 고현천 독봉교 심각 단계',rain:59.2,next:86.0,river:3.24,riverStatus:'위험',warning:'호우경보',
  // 11-29 심사 점검: 01:10 시점에는 01:21 거제시 문자가 아직 오지 않았다 → 그때까지 온 01:05 홍수통제소 문자.
  alert:{sentAt:'2026-08-17T01:05:46+09:00',sender:'낙동강홍수통제소',text:'오늘 01:00 고현천 거제시(독봉교)지점 심각단계. 하천범람에 대비하시기 바랍니다.'},zones:[Z.dokbong]},
 '도로 통제':{at:'2026-08-17T02:45:00+09:00',stage:'호우경보 · 고현 일대 교차로 출입 금지',rain:86.0,next:116.8,river:3.27,riverStatus:'위험',warning:'호우경보',
  alert:{sentAt:'2026-08-17T02:44:00+09:00',sender:'거제시',text:'고현천 수위상승에 따라 고현천 일원 차량 및 보행자 통행을 금지합니다.'},zones:[Z.dokbong,Z.sangdong,Z.suyang,Z.dcube,Z.bandabi,Z.gohyeon]},
 '대피경로 재탐색':{at:'2026-08-17T04:10:00+09:00',stage:'호우경보 · 수월천·고현천 일부 범람',rain:111.6,next:86.1,river:3.66,riverStatus:'위험',warning:'호우경보',
  alert:{sentAt:'2026-08-17T04:03:00+09:00',sender:'거제시',text:'수월천,고현천 수위 상승으로 일부 범람이 발생하고 있습니다. 하천주변지역은 접근을 금지하여 주시기 바랍니다.'},zones:[Z.dokbong,Z.sangdong,Z.suyang,Z.dcube,Z.bandabi,Z.gohyeon,Z.suwolxi,Z.suwolcheon]},
};
// 기상청 ASOS 거제(294) 정시 1시간 강수(mm), 2026-08-16 00시 ~ 08-17 19시 KST. 시각 = 그 시각까지 1시간 동안 내린 비.
const ASOS_294_START=Date.parse('2026-08-16T00:00:00+09:00');
const ASOS_294=[0.3,0.8,0.4,0,0.9,5.7,5.6,1.3,0.1,2.2,6.8,3.5,5,7.2,19.2,21.9,20.8,30.5,32.3,18.1,22.2,12.2,7.3,21.2,28.1,59.2,86,116.8,111.6,86.1,49.1,19.5,3.6,4.6,2.8,2.5,3.5,32.1,22.7,17.9,15.2,3.1,2.4,1.4];
const asosAt=(ms:number)=>{const i=Math.round((ms-ASOS_294_START)/3600_000);return i>=0&&i<ASOS_294.length?ASOS_294[i]:null;};
export const DOKBONG_THRESHOLDS={attention:2,warning:2.4,alarm:2.7,severe:3.07};
/** 그 시점 기준 지난 12시간과 다음 6시간의 실제 ASOS 거제 시간 강수. */
export function realCaseRain(state:DemoState){
 const m=realCaseMoment(state);if(!m)return null;const hour=Math.floor(Date.parse(m.at)/3600_000)*3600_000;
 const pt=(ms:number)=>({at:new Date(ms).toISOString(),rain:asosAt(ms),stations:1});
 return {past:Array.from({length:12},(_,i)=>pt(hour-(11-i)*3600_000)),next:Array.from({length:6},(_,i)=>pt(hour+(i+1)*3600_000)),label:`${REAL_CASE_NAME} · ${kstCaseTime(m.at)} 기준`};
}
// 같은 기간 거제 침수 관련 재난문자 원문(거제_사건시간표_2026-08/timeline_rows, 산사태 경보 제외). 각 시점까지 온 것만 쓴다.
const CASE_ALERTS:ReadonlyArray<{sentAt:string;text:string}>=[
 {sentAt:'2026-08-16T08:37:15+09:00',text:'[거제시] 현재 호우주의보 발효중입니다. 하천, 해안가, 급경사지 등 위험지역 접근금지 및 외출자제'},
 {sentAt:'2026-08-16T14:00:44+09:00',text:'[행정안전부] 오늘 14:00 경남(통영,거제) 호우경보. 위험지역 출입 금지, 대피권고를 받으면 즉시 대피'},
 {sentAt:'2026-08-16T14:07:07+09:00',text:'[거제시] 오늘 14:00 거제지역 호우경보 발효. 대조기(만조)와 겹쳐 해안가 및 저지대 침수 위험'},
 {sentAt:'2026-08-16T17:52:00+09:00',text:'[경상남도] 통영(한산), 거제(동부,남부) 50mm/h 이상 호우로 피해 우려. 안전한 곳으로 대피 권고'},
 {sentAt:'2026-08-16T21:31:00+09:00',text:'[경상남도] 거제시 50mm/h 이상 호우로 피해 우려, 안전한 곳으로 대피 권고'},
 {sentAt:'2026-08-17T01:05:46+09:00',text:'[낙동강홍수통제소] 오늘 01:00 고현천 거제시(독봉교)지점 심각단계. 하천범람에 대비'},
 {sentAt:'2026-08-17T01:21:00+09:00',text:'[거제시] 오늘 01:00 고현천 홍수정보(심각단계) 발령. 하천변·산책로·저지대 도로 출입 금지, 인근 주민 대피'},
 {sentAt:'2026-08-17T02:10:00+09:00',text:'[거제시청] 거제시 전역 시민은 산사태위험 및 하천범람에 대비하여 안전한 지역으로 대피'},
 {sentAt:'2026-08-17T02:22:56+09:00',text:'[거제시] 상동동 교차로, 중곡로터리~보건소, 수양동 하나로마트 앞, 장평디큐브앞, 고현반다비 앞 교차로 출입 금지'},
 {sentAt:'2026-08-17T02:42:00+09:00',text:'[거제시] 문동저수지 월류 위험, 인근 주민 즉시 고지대로 대피'},
 {sentAt:'2026-08-17T02:44:00+09:00',text:'[거제시] 고현천 수위상승에 따라 고현천 일원 차량 및 보행자 통행 금지'},
 {sentAt:'2026-08-17T03:01:00+09:00',text:'[거제시] 수월자이 정문쪽 침수로 차량 통행 제한'},
 {sentAt:'2026-08-17T03:48:00+09:00',text:'[거제시] 거제면 서정천 범람으로 서정천 일대 주민 외출 금지'},
 {sentAt:'2026-08-17T04:03:00+09:00',text:'[거제시] 수월천·고현천 수위 상승으로 일부 범람 발생. 하천주변 접근 금지'},
];
/** 그 시점까지(24시간 안) 실제로 온 침수 관련 재난문자. 최신순. */
export function realCaseAlerts(state:DemoState){const m=realCaseMoment(state);if(!m)return [];const at=Date.parse(m.at);return CASE_ALERTS.filter(a=>{const t=Date.parse(a.sentAt);return t<=at&&at-t<=24*3600_000;}).slice().reverse();}
export function realCaseRiver(state:DemoState):LiveRiver|undefined{
 const m=realCaseMoment(state);if(!m)return undefined;
 return {ok:true,stationName:'거제시(독봉교)',riverName:'고현천',distanceKm:1.2,observedAt:m.at,waterLevel:m.river,status:m.riverStatus,thresholdAvailable:true,basinMatched:false,thresholds:{...DOKBONG_THRESHOLDS},sourceUrl:'https://www.hrfco.go.kr/web/openapiPage/reference.do'};
}
export function realCaseMoment(state:DemoState){return (REAL_CASE_MOMENTS as Record<string,CaseMoment|undefined>)[state];}
export const kstCaseTime=(iso:string)=>{const d=new Date(Date.parse(iso)+9*3600_000);return `${d.getUTCFullYear()}.${String(d.getUTCMonth()+1).padStart(2,'0')}.${String(d.getUTCDate()).padStart(2,'0')} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
// 등록 대피시설(행정안전부 임시주거시설). 당시 개방·빈자리는 기록이 없어 '운영정보 미제공'.
const CASE_SHELTERS=[{id:'shelter-412',name:'거제반다비체육센터',address:'경상남도 거제시 계룡로 149(고현동)',lat:34.88253816923267,lng:128.62046778202082,capacity:250},{id:'shelter-307',name:'고현동주민자치센터',address:'경상남도 거제시 계룡로11길 21(고현동)',lat:34.88210691197622,lng:128.61861169338252,capacity:50}];
export function controlSnapshot(state:DemoState,id:ControlRegionId='geoje'):MockData {
 const m=realCaseMoment(state);
 if(!m)throw Error('Synthetic fixtures are unavailable in live mode');
 void id;const base=scenarioData(state);const origin=base.userLocation;
 const weather={...base.weather,currentRainfall:m.rain,expectedRainfall1h:m.next,riverLevel:m.river,riverLevelStatus:m.riverStatus};
 const zones=m.zones.map(z=>({id:'case-'+z.id,type:z.type,name:z.name,lat:z.lat,lng:z.lng,severity:z.severity,description:z.text,source:`${z.sender} 재난문자(2026.08)`,observedAt:z.sentAt}));
 // 판단식은 그 시점을 '지금'으로 두고 돌린다(실제 시각이 지나 '오래된 자료'로 빠지지 않게).
 const now=Date.parse(m.at),iso=new Date(now).toISOString();
 // 11-29 심사 점검: 당시 예보는 확보하지 못했다. 다음 1시간 실측(m.next)은 사후 관측이라 점수에 넣지 않고 참고로만 보여 준다.
 const risk=assessRisk({weather:{ok:true,observedAt:iso,currentRainfall:m.rain},river:{ok:true,observedAt:iso,waterLevel:m.river,status:m.riverStatus,thresholdAvailable:true,basinMatched:false,standardWatershed:{basinId:'250302',basinName:'사등천',sourceUrl:'https://www.wamis.go.kr/',reason:'관측소와 조회 위치가 같은 WAMIS 표준유역(250302 사등천) 안 · 관측소 전용 유역이 아니어서 경계·심각일 때만 단계를 올림'},distanceKm:1.2,stationName:'거제시(독봉교)'},traffic:{ok:true,fetchedAt:iso,items:zones}},now);
 const dist=(p:{lat:number;lng:number})=>Math.round(Math.hypot((p.lat-origin.lat)*111.32,(p.lng-origin.lng)*111.32*Math.cos(origin.lat*Math.PI/180))*10)/10;
 return {...base,userLocation:{...origin,address:'경남 거제시 고현동 · 실제 사례 재현'},weather,riskZones:zones,
  shelters:CASE_SHELTERS.map(s=>({id:s.id,name:s.name,address:s.address,lat:s.lat,lng:s.lng,distance:dist(s),estimatedTimeWalk:Math.max(1,Math.round(dist(s)*15)),estimatedTimeDrive:Math.max(1,Math.round(dist(s)*4)),status:'운영정보 미제공' as const,capacity:s.capacity,capacityAvailable:false,isHigherGround:false,wheelchairAccessible:false,source:'행정안전부 등록 임시주거시설 · 당시 개방·빈자리 기록 없음',phone:''})),
  aiAnalysis:{...risk,factors:risk.factors?.map(f=>f.id==='forecast'?{...f,value:`${m.next} mm · 사후 관측(점수 제외)`,detail:'당시 예보 자료를 확보하지 못해 점수에서 뺐습니다. 다음 1시간에 실제로 내린 비(ASOS 거제)는 참고로만 보여 줍니다.'}:f.id==='rain'?{...f,detail:'기상청 ASOS 거제(294) 정시 1시간 강수 · '+kstCaseTime(m.at)}:f)}
 };
}
export function controlObservations(state:DemoState):NationalObservation[]{
 if(!realCaseMoment(state))return [];
 return CONTROL_REGIONS.map(spec=>{const data=controlSnapshot(state,spec.id);return {region:queryRegions.find(r=>r.province===spec.province&&r.district===spec.district&&!r.town)!,rain:data.weather.currentRainfall,synthetic:true,score:data.aiAnalysis.score,level:data.aiAnalysis.level,scenarioAdvisory:state==='호우주의보'};});
}
export {demoReviews,reviewDemo,filterDemoReports,type ReviewItem} from './reportFixtures';
export type ArchiveFacility={id:string;name:string;address:string;province:string;district:string;lat:number;lng:number;capacity?:number;regionStatus:'matched'|'unresolved';distanceKm?:number};
// 11-24 개선안 8: 대피시설 화면 기본 범위 = 조회 위치 반경(직선거리) 가까운 순.
export const ARCHIVE_NEAR_KM=10;
export function nearbyArchive(items:ArchiveFacility[],point:{lat:number;lng:number},km=ARCHIVE_NEAR_KM):ArchiveFacility[]{
 const rad=Math.PI/180,cos=Math.cos(point.lat*rad);
 return items.filter(i=>Number.isFinite(i.lat)&&Number.isFinite(i.lng)).map(i=>{const dy=(i.lat-point.lat)*111.32,dx=(i.lng-point.lng)*111.32*cos;return {...i,distanceKm:Math.hypot(dx,dy)};}).filter(i=>i.distanceKm<=km).sort((a,b)=>a.distanceKm-b.distanceKm);
}
export type FacilityArchive={source:string;sourceUrl:string;fetchedAt:string;sourceSha256:string;totalCount:number;invalidCount:number;unresolvedCount:number;items:ArchiveFacility[]};
export function archivePage(items:ArchiveFacility[],query:string,province:string,page:number,size=12){
 const q=query.trim().toLocaleLowerCase('ko');
 const filtered=items.filter(i=>(!province||province==='__held'?(!province||i.regionStatus==='unresolved'):i.province===province)&&(!q||(i.name+' '+i.address).toLocaleLowerCase('ko').includes(q)));
 const pages=Math.max(1,Math.ceil(filtered.length/size)),current=Math.max(0,Math.min(page,pages-1));
 return {total:filtered.length,pages,page:current,items:filtered.slice(current*size,(current+1)*size)};
}
