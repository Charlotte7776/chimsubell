import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DISPLAY_MODE_KEY, parseDisplayMode, readDisplayMode, writeDisplayMode } from '../src/domain/displayPreferences';
import { seniorHomePresentation } from '../src/domain/seniorHome';
import { DisplaySettingsView } from '../src/components/DisplaySettings';
import { SeniorHomeView, type SeniorHomeViewProps } from '../src/components/SeniorHomeView';
import { DisplayPreferencesProvider } from '../src/DisplayPreferences';
import type { AIRiskAnalysis } from '../src/types';

const now = Date.parse('2026-10-21T05:35:00Z'), at = new Date(now-35*60_000).toISOString();
const noop = () => {};
const risk = (level: AIRiskAnalysis['level'] = '낮음'): AIRiskAnalysis => ({level,score:level === '판단 보류'?null:level==='위험'?90:0,reason:'합성 시험',actions:['침수·통제 구간에 들어가지 마세요.']});
const props = (): SeniorHomeViewProps => ({
  risk:risk(),disclosure:{pending:false,badges:['수위 유역 미확인'],note:'낮은 지수도 통행 안전을 보장하지 않습니다.'},locationLabel:'공개 기준 조회 지점 · 합성 시험',lastUpdated:'14:35',
  weather:{ok:true,currentRainfall:2,observedAt:at,expectedRainfall1h:0.5,forecastAmount:{kind:'less-than',mm:1},forecastIssuedAt:new Date(now-5*60_000).toISOString(),forecastAt:new Date(now+25*60_000).toISOString()},
  rainValue:2,rainAvailable:true,observation:{observedAt:at,now},onNavigate:noop,onChooseLocation:noop,onGps:noop,onRefresh:noop,
});
const render = (overrides: Partial<SeniorHomeViewProps> = {}) => renderToStaticMarkup(React.createElement(SeniorHomeView,{...props(),...overrides}));

for(const value of [undefined,null,'','true','false','1','SENIOR','standard','{"mode":"senior"}','<script>senior</script>']) test(`senior preference: unrecognized value ${String(value)} keeps default view`,()=>{
  assert.equal(parseDisplayMode(value),'standard');
});
test('senior preference: opt-in accepts only the explicit versioned setting value',()=>{
  assert.equal(parseDisplayMode('senior'),'senior');assert.equal(readDisplayMode({getItem:key=>key===DISPLAY_MODE_KEY?'senior':null}),'senior');
});
test('senior preference: missing or blocked storage remains functional and default-off',()=>{
  assert.equal(readDisplayMode(undefined),'standard');assert.equal(readDisplayMode({getItem:()=>{throw Error('blocked');}}),'standard');
  assert.equal(writeDisplayMode(undefined,'senior'),false);assert.equal(writeDisplayMode({setItem:()=>{throw Error('quota');}},'senior'),false);
});
test('senior preference: only a single appearance string is stored, not coordinates or consent',()=>{
  const writes: Array<[string,string]> = [], storage = {setItem:(key:string,value:string)=>writes.push([key,value])};
  assert.equal(writeDisplayMode(storage,'senior'),true);assert.equal(writeDisplayMode(storage,'standard'),true);
  assert.deepEqual(writes,[[DISPLAY_MODE_KEY,'senior'],[DISPLAY_MODE_KEY,'standard']]);
  assert.equal(writeDisplayMode(storage,'malformed' as any),false);assert.equal(writes.length,2);
});
test('senior preference: server rendering does not access browser storage or crash',()=>{
  assert.match(renderToStaticMarkup(React.createElement(DisplayPreferencesProvider,{children:React.createElement('p',null,'설정 기본값')})),/설정 기본값/);
});
test('senior setting: switch is explicitly labeled and off by default',()=>{
  const html=renderToStaticMarkup(React.createElement(DisplaySettingsView,{enabled:false,onChange:noop,onHome:noop}));
  assert.match(html,/role="switch"/);assert.match(html,/어르신 모드/);assert.match(html,/aria-describedby=/);assert.doesNotMatch(html,/ checked=/);
  assert.match(html,/꺼짐/);assert.match(html,/첫 화면에서 확인/);
  // 11-23 사용자 의견(글이 너무 많다): 긴 안내 문장은 뺐다.
  assert.doesNotMatch(html,/위치 권한이나 위험 판단 기준은 바뀌지/);
});
test('senior setting: enabled and failed persistence are announced without claiming a durable save',()=>{
  const html=renderToStaticMarkup(React.createElement(DisplaySettingsView,{enabled:true,saved:false,onChange:noop,onHome:noop}));
  assert.match(html,/ checked=""/);assert.match(html,/켜짐/);assert.match(html,/저장하지 못했어요/);assert.match(html,/role="status"/);
});
test('senior home: low is not called safe and the original score is never modified',()=>{
  const value=risk(), original=JSON.stringify(value), p=props();
  const view=seniorHomePresentation(value,p.disclosure);assert.match(view.explanation,/‘낮음’은 안전하다는 뜻이 아니/);
  assert.equal(JSON.stringify(value),original);assert.equal(value.score,0);assert.doesNotMatch(render(),/>안전</);
});
for(const level of ['경계','위험'] as const) test(`senior home: ${level} action survives pending sources and no reassuring text is substituted`,()=>{
  const value=risk(level), disclosure={pending:true,badges:['강수 조회 중'],note:'공식 안내 우선'};
  const view=seniorHomePresentation(value,disclosure);assert.equal(view.elevated,true);assert.equal(view.title,value.actions![0]);assert.match(view.explanation,/공식 대피 안내/);
  assert.doesNotMatch(view.explanation,/아직 위험 수준을 확정/);assert.match(render({risk:value,disclosure}),/침수·통제 구간에 들어가지 마세요/);
});
test('senior home: offline does not turn an elevated last assessment into a current safe assessment',()=>{
  const html=render({risk:risk('위험'),offline:true,observation:{observedAt:at,now,offline:true}});
  assert.match(html,/마지막 판단 위험 · 최신 미확인/);assert.match(html,/통신이 끊겨/);assert.match(html,/오프라인/);
});
test('senior home: unknown risk and initial loading remain explicit',()=>{
  const html=render({risk:risk('판단 보류'),disclosure:{pending:true,badges:['기관 자료 조회 중'],note:'기관 응답 대기'}});
  assert.match(html,/아직 위험 수준을 확정할 수 없어요/);assert.match(html,/판단 보류/);
});
test('senior home: caution remains caution rather than a generic safe stage',()=>{
  assert.match(render({risk:risk('주의')}),/관측 기반 위험 수준 · 주의/);
});
test('senior home: missing level falls back to judgment deferred',()=>{
  const value=risk();delete value.level;assert.equal(seniorHomePresentation(value,props().disclosure).level,'판단 보류');
});
test('senior home: official alert status and shelter limitations remain visible before details',()=>{
  const html=render();assert.match(html,/공식 재난문자 미연계/);assert.match(html,/발령 여부를 확인할 수 없습니다/);
  assert.match(html,/개방·출입구·빈자리 별도 확인/);assert.doesNotMatch(html,/자료 이용 안내|role="tablist"/);
});
test('senior home: location, map, facility and report actions remain directly available',()=>{
  const html=render();for(const label of ['대피시설 확인하기','지역 확인·바꾸기'])assert.match(html,new RegExp(label));
  assert.doesNotMatch(html,/위험 상황 제보|자동차 경로검사|조건부 후보|보기 설정|자료·수위·판단 근거/);
});
test('senior home: rainfall observation time and age are preserved, separate from page retrieval time',()=>{
  const html=render({observations:React.createElement('p',null,'관측 14:00 KST · 35분 전 자료')});assert.match(html,/관측 14:00 KST · 35분 전 자료/);assert.doesNotMatch(html,/화면 조회 14:35|role="tablist"/);assert.match(html,/비와 수위 한눈에 보기/);
});
test('senior home: a less-than forecast is not displayed as an exact 0.5mm measurement',()=>{
  const html=render();assert.doesNotMatch(html,/>0\.5|발표|14:30 KST|15:00 KST/);
});
test('senior home: expired rainfall cannot be displayed as a current precise measurement',()=>{
  const html=render({rainValue:777.3,observation:{observedAt:at,now:now+121*60_000}});
  assert.doesNotMatch(html,/777\.3/);assert.doesNotMatch(html,/비 정보|forecast-card|home-rain-observation/);
});
test('senior home: unknown observation time hides its value instead of looking current',()=>{
  const html=render({rainValue:777.3,observation:{now}});assert.doesNotMatch(html,/777\.3/);assert.doesNotMatch(html,/비 정보|home-rain-observation/);
});
test('senior home: synthetic scenario is prominently separated from real observations',()=>{
  const html=render({synthetic:true,observation:{synthetic:true,now}});
  assert.match(html,/합성 시연 · 실제 관측·경보·경로가 아니에요/);assert.doesNotMatch(html,/자료 이용 안내/);assert.doesNotMatch(html,/35분 전 자료/);
});
test('senior home: active GPS prevents duplicate location action',()=>{
  const html=render({loading:true,gpsLoading:true});assert.match(html,/disabled=""/);assert.match(html,/위치 확인 중/);assert.match(html,/aria-label="지역 확인·바꾸기"/);
});
test('senior home: raw dynamic labels are escaped rather than executed',()=>{
  const html=render({locationLabel:'<script>bad()</script>',error:'<img src=x onerror=bad()>'});
  assert.doesNotMatch(html,/<script>|<img src=x/);assert.match(html,/&lt;script&gt;/);assert.match(html,/role="alert"/);
});
test('senior home: reviewed community notices are retained but never mixed into synthetic live claims',()=>{
  assert.match(render({communityNotice:'검토 시민 제보 시험'}),/검토 제보에 관한 안내/);
  assert.doesNotMatch(render({communityNotice:'검토 시민 제보 시험',synthetic:true}),/검토 제보에 관한 안내/);
});
test('senior mode wiring: home is opt-in, and standard view and complete default navigation stay present',()=>{
  const home=readFileSync('src/screens/Home.tsx','utf8'), nav=readFileSync('src/components/BottomNavigation.tsx','utf8'), app=readFileSync('src/App.tsx','utf8');
  assert.match(home,/seniorMode \? <SeniorHome\/> : <StandardHome\/>/);assert.match(home,/function StandardHome/);assert.doesNotMatch(nav,/navItems\.filter/);
  assert.match(app,/DisplayPreferencesProvider/);assert.match(nav,/첫 화면/);assert.match(nav,/더보기/);
});
test('senior mode adds no polling, position acquisition, consent write or provider calls of its own',()=>{
  for(const path of ['src/components/SeniorHomeView.tsx','src/components/DisplaySettings.tsx','src/DisplayPreferences.tsx','src/domain/displayPreferences.ts','src/domain/seniorHome.ts']){
    const source=readFileSync(path,'utf8');assert.doesNotMatch(source,/\bfetch\s*\(|getCurrentPosition\s*\(|watchPosition\s*\(|setInterval\s*\(|Notification\.requestPermission/);
  }
});
test('senior mode styles: body, explanations and hit targets are enlarged without affecting the default stylesheet',()=>{
  const css=readFileSync('src/senior-mode.css','utf8');assert.match(css,/\.senior-view\{font-size:20px/);assert.match(css,/min-height:56px/);assert.match(css,/min-height:64px/);
  assert.match(css,/font-size:18px/);assert.match(css,/\.display-senior-preference \.location-consent-dialog/);assert.match(css,/@container\(max-width:340px\)/);
  assert.match(css,/\.senior-view \.senior-home button\{min-height:56px/);assert.match(css,/@container\(max-width:380px\)/);
});
