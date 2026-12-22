// 11-12 대피시설 개방·혼잡: 재난문자 자동 연결 + 관제 입력 + 앱 표시.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isOpeningAlert,matchShelter,openingCheck,regionHints,ruleMentions,sanitizeMentions,ShelterOpeningSync,shelterKey} from '../src/server/shelterOpenings';
import {validateFacilityCheck} from '../src/server/operationsStore';
import {applyFacilityRouteGate,facilityLiveStatus} from '../src/domain/operations';
import {SHELTER_ACTIONS,shelterStatusBody} from '../src/control/ShelterStatusPanel';
import {districtOffice,officeSearchUrl} from '../src/domain/facilityPresentation';

const SHELTERS=[
  {id:'s1',name:'고현초등학교',address:'경상남도 거제시 고현동 1'},
  {id:'s2',name:'장평동주민센터',address:'경상남도 거제시 장평동 2'},
  {id:'s3',name:'고현초등학교',address:'경상남도 통영시 무전동 3'},
  {id:'s4',name:'옥포1동 경로당',address:'경상남도 거제시 옥포동 4'},
  {id:'s5',name:'옥포2동 경로당',address:'경상남도 거제시 옥포동 5'},
];
const ALERT={id:'a1',issuedAt:'2026-07-10T05:20:00Z',regions:['경상남도 거제시'],text:'[거제시] 호우경보 발효. 고현초등학교, 장평동 행정복지센터 대피소를 개방하였으니 저지대 주민은 대피바랍니다. 문의 055-639-0000'};

test('only alerts that pair a shelter word with opening/operation are read',()=>{
  assert.equal(isOpeningAlert(ALERT.text),true);
  assert.equal(isOpeningAlert('[거제시] 고현천 범람 우려, 하천변 산책로 출입을 금지합니다.'),false);
  assert.equal(isOpeningAlert('[부산 동구] 임시주거시설 운영을 종료합니다. 귀가 시 주의 바랍니다.'),true);
});

test('rule fallback pulls named facilities and marks closing messages',()=>{
  assert.deepEqual(ruleMentions(ALERT.text).map(m=>[m.name,m.state]),[['고현초등학교','개방'],['장평동 행정복지센터','개방']]);
  assert.deepEqual(ruleMentions('[거제시] 고현초등학교 대피소 운영을 종료합니다.').map(m=>m.state),['운영종료']);
  assert.deepEqual(ruleMentions('[거제시] 가까운 대피소 개방 중, 인근 주민센터로 대피 바랍니다.'),[],'이름 없는 표현은 버린다');
});

test('AI output is kept only when the name is written in the alert',()=>{
  const out=sanitizeMentions(ALERT.text,{shelters:[{name:'고현초등학교',state:'개방',quote:'고현초등학교'},{name:'거제실내체육관',state:'개방',quote:'x'},{name:'장평동 행정복지센터',state:'운영종료',quote:'장평동'}]});
  assert.deepEqual(out.map(m=>[m.name,m.state]),[['고현초등학교','개방'],['장평동 행정복지센터','운영종료']]);
});

test('matching is limited to the alert district and must be unambiguous',()=>{
  const hints=regionHints(ALERT.regions,ALERT.text);assert.deepEqual(hints,['거제시']);
  assert.equal(matchShelter('고현초등학교',SHELTERS,hints)?.id,'s1','통영 동명 학교는 제외');
  assert.equal(matchShelter('장평동 행정복지센터',SHELTERS,hints)?.id,'s2','행정복지센터=주민센터');
  assert.equal(matchShelter('경로당',SHELTERS,hints),null,'여러 곳이 맞으면 연결하지 않음');
  assert.equal(matchShelter('고현초등학교',SHELTERS,[]),null,'지역 없으면 연결하지 않음');
  assert.equal(shelterKey('고현초등학교 대피소'),'고현초등학교');
});

test('saved record is a valid facility check: open, seats unknown, phone stripped, 12h validity',()=>{
  const now=Date.parse('2026-07-10T05:30:00Z');const check=openingCheck(ALERT,{name:'고현초등학교',state:'개방',quote:'고현초등학교 대피소 개방 055-639-0000'},SHELTERS[0],now);
  assert.equal(check.operation,'open');assert.equal(check.remainingPlaces,null);assert.doesNotMatch(check.source,/055/);
  assert.match(check.source,/^재난문자 자동 연결 · 거제시 7\/10 14:20 발송/);
  assert.doesNotThrow(()=>validateFacilityCheck(check,now));
  const status=facilityLiveStatus(check,now)!;assert.equal(status.label,'개방');assert.equal(status.via,'재난문자 안내');assert.equal(status.at,'14:20');
});

test('sync: extracts once per alert, falls back to rules without a key, and ignores rejected (older) saves',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'opening-'));const path=join(dir,'s.json');let calls=0;
  const sync=new ShelterOpeningSync(path,async()=>{calls++;return null;},()=>Date.parse('2026-07-10T05:30:00Z'));
  const saved:string[]=[];const save=async(c:{shelterId:string})=>{if(saved.includes(c.shelterId))throw Error('older');saved.push(c.shelterId);};
  assert.equal(await sync.sync([ALERT],async()=>SHELTERS,save),2);
  assert.equal(await sync.sync([ALERT],async()=>SHELTERS,save),0,'두 번째는 저장소가 거부 → 0');
  assert.equal(calls,1,'같은 문자는 다시 해석하지 않음');assert.equal(sync.peek('a1')?.via,'rule');
  assert.equal(JSON.parse(readFileSync(path,'utf8')).version,1);
  const old={...ALERT,id:'a0',issuedAt:'2026-07-09T05:00:00Z'};assert.equal(await new ShelterOpeningSync(join(dir,'t.json'),async()=>null,()=>Date.parse('2026-07-10T05:30:00Z')).sync([old],async()=>SHELTERS,save),0,'12시간 지난 문자는 보지 않음');
});

test('operator buttons build valid checks; full blocks route guidance, busy needs open',()=>{
  const now=Date.parse('2026-07-10T06:00:00Z');
  for(const a of SHELTER_ACTIONS)assert.doesNotThrow(()=>validateFacilityCheck(shelterStatusBody('s1',a,undefined,now),now),a.id);
  const busy=validateFacilityCheck(shelterStatusBody('s1',SHELTER_ACTIONS[1],undefined,now),now);assert.equal(busy.crowding,'busy');assert.equal(facilityLiveStatus(busy,now)!.label,'개방 · 혼잡');assert.equal(facilityLiveStatus(busy,now)!.via,'관제 입력');
  const full=validateFacilityCheck(shelterStatusBody('s1',SHELTER_ACTIONS[2],undefined,now),now);assert.equal(facilityLiveStatus(full,now)!.tone,'full');
  const route={status:'candidate',safetyGrade:'',path:[{lat:1,lng:1}],distanceKm:1,durationMinutes:1,avoidedHazards:0,message:'',checkedAt:'',limitations:[]} as never;
  assert.equal(applyFacilityRouteGate(route,full,{lat:1,lng:1},now).status,'unverified');
  assert.throws(()=>validateFacilityCheck({...shelterStatusBody('s1',SHELTER_ACTIONS[3],undefined,now),crowding:'busy'},now));
  const prev={...busy,checkedAt:new Date(now+5000).toISOString()};assert.ok(Date.parse(shelterStatusBody('s1',SHELTER_ACTIONS[0],prev,now).checkedAt)>Date.parse(prev.checkedAt),'이전 기록보다 늦은 시각');
});

test('app call button: facility phone first, otherwise a district-office search link (no invented numbers)',()=>{
  assert.equal(districtOffice({address:'경상남도 거제시 고현동 1'}),'거제시청');
  assert.equal(districtOffice({district:'관악구'}),'관악구청');
  assert.equal(districtOffice({address:'세종특별자치시 한솔동'}),'');
  assert.equal(officeSearchUrl('거제시청'),'https://map.kakao.com/link/search/%EA%B1%B0%EC%A0%9C%EC%8B%9C%EC%B2%AD');
});
