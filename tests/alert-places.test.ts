// 11-11 AI 재난문자 해석: 원문 대조, 일반 표현 제외, 행정구역 핀 제외, 저장·재시도, 키 없음 처리.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AlertPlaceStore,groundedIn,regionHint,sanitizePlaces,extractAlertPlaces,acceptMatch,searchQueries,placeTokens,type AlertPlace} from '../src/server/alertPlaces';

const SMS='[거제시] 통행제한 안내 1. 명진터널 양방향(상동쪽) 2.신현1교 삼거리(연초쪽) 산사태로 통행제한 되니 참고하시기 바랍니다. [거제시]';

test('grounding keeps names written in the message and drops invented ones',()=>{
  assert.ok(groundedIn(SMS,'명진터널 양방향(상동쪽)'));
  assert.ok(groundedIn(SMS,'신현1교 삼거리'));
  assert.ok(groundedIn('[거제시] 송정IC~수월삼거리 양방향 차량통제','송정IC~수월삼거리'));
  assert.ok(!groundedIn(SMS,'고현천'));
  assert.ok(!groundedIn(SMS,'명진터널 앞 지하차도'));
});

test('sanitize drops ungrounded, duplicate and malformed places and coerces unknown enums',()=>{
  const out=sanitizePlaces(SMS,{places:[{name:'명진터널',kind:'터널',action:'통제·금지',quote:'명진터널 양방향'},{name:'명진터널',kind:'터널',action:'통제·금지',quote:''},
    {name:'거가대교',kind:'교량',action:'통제·금지',quote:''},{name:'신현1교 삼거리',kind:'모름',action:'모름',quote:'x'},{name:5}]});
  assert.deepEqual(out.map(p=>[p.name,p.kind,p.action]),[['명진터널','터널','통제·금지'],['신현1교 삼거리','기타','기타']]);
  assert.deepEqual(sanitizePlaces(SMS,'not json'),[]);
});

test('a search result is accepted only when it contains the key word of the place',()=>{
  assert.ok(acceptMatch('옥포 국산초등학교 앞 사거리','국산초등학교'));
  assert.ok(!acceptMatch('옥포 국산초등학교 앞 사거리','웅이네어묵이야기'));
  assert.ok(!acceptMatch('고현반다비 앞 교차로','고현사거리'));
  assert.ok(!acceptMatch('장승포 애광원~옥림마을','장승포해안도로'));
  assert.ok(acceptMatch('상동동 교차로','상동교차로'));
  assert.ok(!acceptMatch('장평파출소~장평포레나 정문구간','고현파출소'));
  assert.ok(acceptMatch('장평디큐브앞','디큐브 거제백화점'));
  // 11-12 부산 동구 실측: 종류 이름(지하차도)만 맞는 다른 시설은 받지 않는다.
  assert.ok(!acceptMatch('초량1,2 지하차도','북항지하차도'));
  assert.ok(acceptMatch('초량1,2 지하차도','초량지하차도'));
  assert.ok(!acceptMatch('동천 보행데크','온천천 보행데크'));
  assert.ok(acceptMatch('무심천 하상도로','하상도로'),'하상도로는 종류 이름으로 보지 않는다');
  assert.deepEqual(searchQueries('옥포 국산초등학교 앞 사거리','거제시'),['거제시 옥포 국산초등학교 앞 사거리','거제시 옥포 국산초등학교','거제시 국산초등학교']);
  assert.deepEqual(placeTokens('명진터널 양방향(상동쪽)'),['명진터널']);
});

test('region hint comes from the receiving district or the sender tag',()=>{
  assert.equal(regionHint(['경상남도 거제시'],'x'),'거제시');
  assert.equal(regionHint(['경상남도'],'[거제시] 안내'),'거제시');
  assert.equal(regionHint(['경상남도'],'[행정안전부] 안내'),'');
});

test('store extracts once per alert, geocodes only pinnable places, persists, and classifies unrelated messages once',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rainpath-places-'));const path=join(dir,'places.json');
  let calls=0;const queries:string[]=[];
  const extract=async(text:string):Promise<AlertPlace[]>=>{calls++;return text.includes('명진터널')?[{name:'명진터널 양방향(상동쪽)',kind:'터널',action:'통제·금지',quote:'명진터널'},{name:'상동동',kind:'행정구역',action:'통제·금지',quote:'상동'}]:[];};
  const geocode=async(q:string)=>{queries.push(q);return [{lat:1,lng:1,address:'경남 거제시 상동동',placeName:'상동 어묵집'},{lat:34.88,lng:128.62,address:'경남 거제시 상동동',placeName:'명진터널'}];};
  try{
    const store=new AlertPlaceStore(path,geocode,extract);
    const items=[{id:'1',text:SMS,regions:['경상남도 거제시']},{id:'2',text:'[행정안전부] 물놀이 안전수칙 준수 바랍니다',regions:['경상남도']}];
    await store.run(items.filter(i=>i.id==='1'));
    // 11-24: 이미 해석한 1번은 다시 보내지 않는다. 장소 핵심어가 없는 2번(물놀이)도 침수 관련 판단을 위해 한 번은 보낸다(장소는 없음).
    store.schedule(items);await new Promise(r=>setTimeout(r,30));
    assert.equal(calls,2);assert.deepEqual(queries,['거제시 명진터널']);
    store.schedule(items);await new Promise(r=>setTimeout(r,30));assert.equal(calls,2,'같은 문자는 한 번만');
    assert.equal(store.peek('1')?.[0].matched,'명진터널');
    const attached=store.attach(items);assert.equal(attached[0].places?.[0].lat,34.88);assert.equal(attached[0].places?.[1].lat,undefined);assert.equal(attached[1].places,undefined);
    const reloaded=new AlertPlaceStore(path,geocode,extract);assert.equal(reloaded.peek('1')?.length,2);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('without an API key extraction is skipped, not treated as an empty answer',async()=>{
  const saved=process.env.ANTHROPIC_API_KEY;delete process.env.ANTHROPIC_API_KEY;
  try{assert.equal(await extractAlertPlaces(SMS),null);}finally{if(saved!==undefined)process.env.ANTHROPIC_API_KEY=saved;}
});
