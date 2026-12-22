import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const __dirname=dirname(fileURLToPath(import.meta.url));
import {DANGER_VIBRATION,dangerAlarmMessage,dangerTransition,readDangerAlarmPreference} from '../src/domain/dangerAlarm';

test('danger alarm fires only on a transition into 위험, never while staying there or leaving it',()=>{
 assert.equal(dangerTransition('낮음','위험'),true);assert.equal(dangerTransition(null,'위험'),true);assert.equal(dangerTransition('경계','위험'),true);
 assert.equal(dangerTransition('위험','위험'),false);assert.equal(dangerTransition('위험','경계'),false);assert.equal(dangerTransition('낮음','경계'),false);assert.equal(dangerTransition(undefined,'판단 보류'),false);
});
test('danger alarm message names the place and time, labels synthetic runs and never claims to be an official alert',()=>{
 const now=Date.parse('2026-11-01T06:05:00Z');
 const live=dangerAlarmMessage({address:'경남 거제시 고현동',synthetic:false,now});
 assert.equal(live.title,'[침수벨] 침수 위험!');assert.match(live.body,/^15:05 경남 거제시 고현동 /);assert.match(live.body,/공식 재난문자가 아닙니다/);assert.deepEqual(live.vibrate,DANGER_VIBRATION);
 const demo=dangerAlarmMessage({address:'',synthetic:true,now});
 assert.equal(demo.title,'[합성 시연] 침수 위험!');assert.match(demo.body,/조회 지역/);assert.match(demo.body,/실제 경보가 아닙니다/);assert.equal(demo.synthetic,true);
 assert.equal(readDangerAlarmPreference({getItem:()=>'off'}),'off');assert.equal(readDangerAlarmPreference({getItem:()=>null}),'on');assert.equal(readDangerAlarmPreference(undefined),'on');
});
test('risk colour tokens: green for 낮음, yellow for 주의·경계, red for 위험, shared by app and dashboard; facility button no longer solid green',()=>{
 const css=readFileSync(resolve(__dirname,'../src/risk-colors.css'),'utf8');
 for(const sel of ['.home-risk-card[data-level=낮음]','.senior-status.level-낮음','.desk-risk[data-level=낮음]','.national-risk-card[data-level=낮음]'])assert.ok(css.includes(sel),sel);
 assert.match(css,/--risk-safe:#1f7a52/);assert.match(css,/--risk-watch:#d9a400/);assert.match(css,/--risk-danger:#c62828/);
 assert.match(css,/\.home-risk-card\[data-level=주의\],\.app-shell \.home-risk-card\.risk-elevated\[data-level=경계\]\{background:var\(--risk-watch-bg\)/);
 assert.match(css,/\.senior-status\.elevated\.level-위험\{background:var\(--risk-danger-bg\)/);
 assert.match(css,/\.home-facility-bar[^{]*\{background:#d7f0e3/);assert.doesNotMatch(css,/home-facility-bar[^{]*\{background:#16734c/);
 const main=readFileSync(resolve(__dirname,'../src/main.tsx'),'utf8');assert.ok(main.trimEnd().endsWith("import './risk-colors.css';")||main.includes("import './risk-colors.css';"));
 const sw=readFileSync(resolve(__dirname,'../public/sw.js'),'utf8');assert.match(sw,/notificationclick/);
});
