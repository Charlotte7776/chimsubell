import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {controlSnapshot,controlObservations,CONTROL_REGIONS,archivePage,demoReviews,reviewDemo,realCaseAlerts,realCaseMoment,realCaseRain,realCaseRiver} from '../src/control/controlFixtures';
import {priorityRainRegions} from '../src/domain/nationalOverview';
import {ControlSources,ControlEvidence} from '../src/control/ControlPanels';

test('live mode cannot expose generated observation fixtures',()=>{assert.deepEqual(controlObservations('평상시'),[]);assert.throws(()=>controlSnapshot('평상시','geoje'));assert.equal(priorityRainRegions(controlObservations('침수위험'),{synthetic:false}).length,0);});
// 11-29 데이터 모드 4종 = 2026년 8월 거제 집중호우의 실제 시점(ASOS 거제 294 · 독봉교 · 재난문자 원문).
test('each scenario is a real Geoje 2026-08 moment with recorded rain, next-hour rain and Dokbong level',()=>{
 const expect={'호우주의보':[7.2,19.2,1.58],'침수위험':[59.2,86,3.24],'도로 통제':[86,116.8,3.27],'대피경로 재탐색':[111.6,86.1,3.66]} as const;
 for(const [s,[rain,next,river]] of Object.entries(expect)){const d=controlSnapshot(s as never);assert.equal(d.weather.currentRainfall,rain);assert.equal(d.weather.expectedRainfall1h,next);assert.equal(d.weather.riverLevel,river);assert.match(realCaseMoment(s as never)!.at,/^2026-08-1[67]T/);}
 assert.equal(CONTROL_REGIONS.length,1,'fictional regions without a real case are removed');
 const rows=controlObservations('침수위험');assert.equal(rows.length,1);assert.equal(rows[0].rain,59.2);
});
// 11-29: 당시 예보가 없어 사후 관측을 점수에서 빼자 자료 충족 55% → 13:00(강수 7.2mm)는 '판단 보류'(낮음으로 단정하지 않음).
test('observation-only stage under the real advisory is held (no forecast then) while the real alert text is kept',()=>{
 const d=controlSnapshot('호우주의보');assert.equal(d.aiAnalysis.level,'판단 보류');assert.equal(controlObservations('호우주의보')[0].scenarioAdvisory,true);assert.match(realCaseMoment('호우주의보')!.alert.text,/호우주의보 발효중/);
 assert.equal(controlSnapshot('침수위험').aiAnalysis.level,'위험');
});
test('risk zones are the real alert places with sender and time; shelters are registered ones with unknown operations',()=>{
 const d=controlSnapshot('도로 통제');assert.deepEqual(d.riskZones.map(z=>z.name),['고현천 독봉교','상동동 교차로','수양동 하나로마트 앞','장평디큐브 앞','고현반다비 앞 교차로','고현천 일원']);
 assert.ok(d.riskZones.every(z=>/재난문자\(2026\.08\)/.test(z.source??'')&&/^2026-08-17T/.test(z.observedAt??'')));assert.equal(d.riskZones.filter(z=>z.severity==='blocked').length,5);
 for(const s of d.shelters){assert.equal(s.status,'운영정보 미제공');assert.equal(s.capacityAvailable,false);assert.match(s.source??'',/행정안전부 등록/);}
 const r=realCaseRain('대피경로 재탐색')!;assert.equal(r.past.length,12);assert.equal(r.past[11].rain,111.6);assert.deepEqual(r.next.map(p=>p.rain),[86.1,49.1,19.5,3.6,4.6,2.8]);
 assert.equal(realCaseRiver('침수위험')!.thresholds!.severe,3.07);
 assert.equal(realCaseAlerts('호우주의보').length,1);assert.match(realCaseAlerts('도로 통제')[0].text,/고현천 일원/);assert.ok(realCaseAlerts('대피경로 재탐색').every(a=>Date.parse(a.sentAt)<=Date.parse('2026-08-17T04:10:00+09:00')));
 assert.throws(()=>controlSnapshot('평상시'));
});
test('source and risk panels say real case, not simulation, for the recorded values',()=>{const data=controlSnapshot('침수위험');const html=renderToStaticMarkup(React.createElement(ControlSources,{data,caseLabel:'2026년 8월 거제 집중호우 · 2026.08.17 01:10'}));assert.match(html,/59\.2 mm\/h/);assert.match(html,/실제 사례 기록/);assert.match(html,/시민 제보·CCTV/);const why=renderToStaticMarkup(React.createElement(ControlEvidence,{risk:data.aiAnalysis,synthetic:true,onMore:()=>{},realCase:{label:'2026.08.17 01:10 기준',past:[],next:[]}}));assert.match(why,/90점/);assert.match(why,/실제 사례 기록/);});
test('review demo requires a note, rejects non-demo IDs and mutates copies only',()=>{const rows=demoReviews('전주'),original=JSON.stringify(rows);assert.equal(reviewDemo(rows,rows[0].id,'검토 완료',''),rows);assert.equal(reviewDemo(rows,'real-report-1','검토 완료','확인'),rows);const next=reviewDemo(rows,rows[0].id,'보류','범위 확인 필요');assert.equal(next[0].state,'보류');assert.equal(JSON.stringify(rows),original);assert.equal(next[1],rows[1]);});
test('archive reconciles every valid coordinate row and retains unresolved region rows',()=>{const archive=JSON.parse(readFileSync('public/control-facilities.json','utf8'));const bytes=readFileSync('data/shelters-national.json');assert.equal(archive.sourceSha256,createHash('sha256').update(bytes).digest('hex'));assert.equal(archive.totalCount,15914);assert.equal(archive.items.length,15911);assert.equal(archive.invalidCount,3);assert.equal(archivePage(archive.items,'','__held',0).total,2);const ids=new Set<string>();const pages=archivePage(archive.items,'','',0).pages;for(let page=0;page<pages;page++)archivePage(archive.items,'','',page).items.forEach(i=>ids.add(i.id));assert.equal(ids.size,15911);assert.ok(!archive.items.some(i=>'phone' in i||'operationalEvidence' in i));});
test('archive search and province change clamp pagination without losing matching records',()=>{const archive=JSON.parse(readFileSync('public/control-facilities.json','utf8'));const r=archivePage(archive.items,'','경상남도',9000);assert.equal(r.total,1644);assert.equal(r.page,r.pages-1);const small=archivePage(archive.items,'no_such_test_facility','',100);assert.equal(small.page,0);assert.equal(small.total,0);assert.equal(small.pages,1);});
