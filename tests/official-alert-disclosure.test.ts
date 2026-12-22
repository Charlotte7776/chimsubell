import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {OfficialAlertNotice} from '../src/components/OfficialAlertNotice';
import {HomeRiskCard} from '../src/components/HomeRiskCard';
import {DashboardRiskSummary} from '../src/components/DashboardCards';
import {DataReceptionView} from '../src/components/DataReceptionCard';
import {OFFICIAL_ALERT_NOTICE,riskActionForDisplay,riskStageCaution} from '../src/domain/riskCommunication';
import {assessRisk} from '../src/domain/risk';
import {homeDisclosure} from '../src/domain/homePresentation';
import {dataReception} from '../src/domain/dataReception';
import type {AIRiskAnalysis,LiveSnapshot} from '../src/types';

const now=Date.parse('2026-10-18T11:30:00Z'),at=new Date(now).toISOString();
const snapshot:LiveSnapshot={location:{lat:34.88,lng:128.62,address:'합성 시험 위치'},updatedAt:at,
 weather:{ok:true,observedAt:at,forecastAt:new Date(now+3600000).toISOString(),currentRainfall:0,expectedRainfall1h:0},
 river:{ok:true,observedAt:at,waterLevel:1,status:'안전',thresholdAvailable:true,basinMatched:true,distanceKm:1},
 traffic:{ok:true,fetchedAt:at,items:[]},shelters:{ok:true,fetchedAt:at,items:[]},radar:{ok:true,dataAvailable:true,connected:true,observedAt:at,receivedAt:at}};
const low=()=>assessRisk({weather:snapshot.weather,river:snapshot.river,traffic:snapshot.traffic!},now);
const renderRisk=(kind:'app'|'dashboard',risk:AIRiskAnalysis,options:Parameters<typeof homeDisclosure>[0])=>renderToStaticMarkup(kind==='app'
 ?React.createElement(HomeRiskCard,{risk,disclosure:homeDisclosure(options),lastUpdated:'20:30'})
 :React.createElement(DashboardRiskSummary,{risk,disclosure:homeDisclosure(options),onInspect:()=>{}}));

test('official alerts remain explicitly unlinked, not a zero-count success',()=>{
 const html=renderToStaticMarkup(React.createElement(OfficialAlertNotice));
 assert.equal(OFFICIAL_ALERT_NOTICE.state,'unlinked');assert.match(html,/공식 재난문자 미연계/);
 assert.match(html,/발령 여부를 확인할 수 없습니다/);assert.match(html,/휴대폰 재난문자·공식 대피명령·현장 통제를 우선/);
 assert.match(html,/data-alert-state="unlinked"/);assert.doesNotMatch(html,/0건|발령 없음|수신 완료|연계 완료|role="alert"|<button/);
});
test('both app and every dashboard view mount the unconditional official status',()=>{
 for(const file of ['src/screens/Home.tsx','src/Dashboard.tsx']){
  const source=readFileSync(file,'utf8');assert.match(source,/^\s*<OfficialAlertNotice(?: compact)?\/>$/m);
 }
});
test('full valid source coverage does not remove low-stage caution or imply alert coverage',()=>{
 const risk=low(),before=JSON.stringify(risk);assert.equal(risk.level,'낮음');assert.equal(risk.coverage,100);
 for(const kind of ['app','dashboard'] as const){const html=renderRisk(kind,risk,{risk,snapshot,now});
  assert.match(html,/‘낮음’은 안전 판정이 아닙니다/);assert.match(html,/재난문자·대피명령·현장 통제를 먼저/);assert.doesNotMatch(html,/>안전</);
 }
 assert.equal(JSON.stringify(risk),before);assert.equal(risk.score,0);
});
test('incomplete, loading and offline UI do not suppress the low safety qualification',()=>{
 for(const options of [{snapshot:null,loading:true},{snapshot,offline:true},{snapshot:{...snapshot,river:{ok:false}}}]){
  const risk=low();for(const kind of ['app','dashboard'] as const){const html=renderRisk(kind,risk,{risk,now,...options});assert.match(html,/‘낮음’은 안전 판정이 아닙니다/);}
 }
});
test('higher hazard and unknown stages retain their actions, stage and missing score',()=>{
 for(const level of ['주의','경계','위험','판단 보류'] as const){const risk={...low(),level,score:level==='판단 보류'?null:90,actions:['침수·통제 구간에 진입하지 마세요.']};
  assert.equal(riskStageCaution(level),null);assert.equal(riskActionForDisplay(risk),risk.actions[0]);
  for(const kind of ['app','dashboard'] as const){const html=renderRisk(kind,risk,{risk,snapshot,now});assert.match(html,new RegExp('>'+level+'<'));assert.match(html,/진입하지 마세요/);assert.doesNotMatch(html,/‘낮음’/);if(level==='판단 보류')assert.match(html,/—/);}
 }
});
test('synthetic low-stage display keeps the simulation label and safety caveat',()=>{
 const risk=low(),html=renderRisk('app',risk,{risk,snapshot:null,synthetic:true,now});
 assert.match(html,/합성 시연/);assert.match(html,/‘낮음’은 안전 판정이 아닙니다/);
});
test('source receipt totals exclude unlinked official alerts even when all five feeds arrived',()=>{
 const html=renderToStaticMarkup(React.createElement(DataReceptionView,{feeds:dataReception(snapshot,now),coverage:100}));
 assert.match(html,/5\/5 수신/);assert.match(html,/공식 재난문자 미연계/);assert.match(html,/기관 수신 수와 별개/);assert.doesNotMatch(html,/6\/6/);
});
test('risk evidence explicitly states official alerts are not used in the index',()=>{
 const source=readFileSync('src/components/RiskEvidence.tsx','utf8');assert.match(source,/OFFICIAL_ALERT_NOTICE\.scoreScope/);
 assert.match(OFFICIAL_ALERT_NOTICE.scoreScope,/現在|현재 위험지수에 반영되지 않습니다/);
});
