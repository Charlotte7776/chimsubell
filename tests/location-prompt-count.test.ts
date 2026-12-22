// 11-12 사용자 의견: 위치 확인 창이 3번 연속으로 떠서 피로하다 → 각 경로에서 사람에게 묻는 창은 1번.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('first-visit consent button counts as the consent for that one GPS request; other GPS buttons still ask once',()=>{
  const ctx=read('src/AppContext.tsx');
  assert.match(ctx,/options\?\.consented===true\?locateCurrentPosition\(\):confirmLocationUse\('once',locateCurrentPosition\)/);
  const intro=read('src/components/LocationIntroduction.tsx');
  assert.match(intro,/onGps=\{\(\) => void locate\(mode === 'intro'\)\}/,'소개 창의 예=동의, 실패 후 다시 찾기는 동의 창 1번');
  assert.match(intro,/void locate\(false\)/,'현재 지역 확인 버튼은 동의 창 1번');
  assert.doesNotMatch(intro,/RegionConfirmation/,'GPS 앞뒤의 지역 확인 창 없음');
  assert.match(intro,/if \(success\) finish\(\)/);
});

test('current-region buttons start GPS directly, the senior picker opens the list directly, and picking a region needs no second confirm',()=>{
  for(const f of ['src/screens/Home.tsx','src/Dashboard.tsx','src/screens/HazardMap.tsx'])assert.match(read(f),/<LocationIntroduction force start="gps"/,f);
  assert.match(read('src/screens/SeniorHome.tsx'),/<LocationIntroduction force start="manual"/);
  assert.match(read('src/screens/Onboarding.tsx'),/<LocationIntroduction force onDone/,'첫 화면은 소개·동의 창 그대로');
  const picker=read('src/components/LocationPicker.tsx');
  assert.doesNotMatch(picker,/RegionConfirmation/);assert.match(picker,/onClose\(\); void chooseLocation\(selected(, \{ remember: true \})?\)/);
});

test('inside the Android app the web header drops its safe-area padding (the app already pads the status bar)',()=>{
  assert.match(read('src/main.tsx'),/if \(hasNativeAlarm\(\)\) document\.documentElement\.classList\.add\('in-app'\)/);
  assert.match(read('src/family-1101.css'),/html\.in-app \.app-shell \.citizen-header\{padding-top:4px\}/);
});
