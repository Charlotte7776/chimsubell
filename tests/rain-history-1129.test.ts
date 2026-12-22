// 11-29 관제 '현재 강수' → 최근 12시간 강수, '침수·통제 제보' → 구간 내용.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {districtHourly,historyHours,NationalLiveFeed} from '../src/server/nationalLive';
import {rainHistoryBars,syntheticRainHistory} from '../src/domain/rainHistory';

const STATIONS=`#START7777
# STN LON LAT ...
  294  128.60459000   34.88818000 41211210     44.83     10.00 4111 159 거제                 ----                 11H20403 4831010800  153 경상남도 거제시 장평동
  313  128.74127000   34.88208000 01111000     70.00     10.00 4111 159 양지암               ----                 11H20403 4831010100  153 경상남도 거제시 능포동
   42  126.59737000   35.93681000 01211111      2.05     10.00    0 146 군산오식도           ----                 21F10501 5213014700 ---- 전북특별자치도 군산시 오식도동
#7777END`;
const hourly=(stamp:string,geoje:number)=>`#START7777
# YYMMDDHHMI   STN  RE  RE     RN  MI     RN  MI     RN  MI QCM     RN  MI QCM
${stamp}   294  60  60   48.4   0   ${geoje.toFixed(1)} -60   35.5  -3  60    9.1 -48  60
${stamp}   313   0  60    1.0   0    0.5 -60    2.0 -59  60    0.0 -59  60
${stamp}    42   0 -99    0.1   0  -99.0 -60  -99.0 -99 -99  -99.0 -99 -99
#7777END`;
const kst=(iso:string)=>new Date(Date.parse(iso)+9*3600_000).toISOString().slice(0,16).replace(/[-T:]/g,'');
const now=Date.parse('2026-11-01T17:20:00+09:00');

test('hour slots end at the latest observed hour and go back 12 hours, oldest first',()=>{
 const slots=historyHours(now,'2026-11-01T08:00:00.000Z');
 assert.equal(slots.length,12);assert.equal(slots[11],'2026-11-01T08:00:00.000Z');assert.equal(slots[0],'2026-10-31T21:00:00.000Z');
 assert.equal(historyHours(now)[11],'2026-11-01T07:00:00.000Z','without a latest observation the previous full hour is used');
});
test('district hourly keeps the max station value and never turns -99 into 0',()=>{
 const stations=[{stn:'294',lat:0,lng:0,name:'',lawId:'4831010800',districtCode:'48310',address:''},{stn:'42',lat:0,lng:0,name:'',lawId:'5213014700',districtCode:'52130',address:''}];
 const out=districtHourly(stations,[{stn:'294',observedAt:'',rainHr1:12,rain60Max:null},{stn:'42',observedAt:'',rainHr1:null,rain60Max:null}]);
 assert.deepEqual(out['48310'],{rain:12,stations:1});assert.equal(out['52130'],undefined,'a missing reading is not a 0 mm hour');
});
test('feed fills missing hours once, marks failed hours as unknown and does not retry them within 30 minutes',async()=>{
 const calls:string[]=[];let clock=now;
 const fetcher=(async(url:URL|string)=>{const u=new URL(String(url));
  if(u.pathname.endsWith('stn_inf.php'))return new Response(Buffer.from(STATIONS),{status:200});
  const tm=u.searchParams.get('tm');calls.push(tm??'latest');
  const stamp=tm??'202611011700';
  if(stamp==='202611011000')return new Response('gateway',{status:504});
  return new Response(Buffer.from(hourly(stamp,Number(stamp.slice(8,10)))),{status:200});}) as typeof fetch;
 const feed=new NationalLiveFeed({key:()=>'k',reserve:async()=>{},fetcher,clock:()=>clock,minStations:1});
 const h=await feed.readRainHistory('48310');
 assert.equal(h.points.length,12);assert.equal(h.state,'partial');
 assert.equal(h.points[11].at,new Date(Date.parse('2026-11-01T17:00:00+09:00')).toISOString());
 assert.equal(h.points[11].rain,17);assert.equal(h.points[11].stations,2,'max of the two Geoje stations');
 const failed=h.points.find(p=>kst(p.at)==='202611011000')!;assert.equal(failed.rain,null);assert.equal(failed.stations,0);
 assert.equal(calls.filter(c=>c!=='latest').length,11,'only the 11 hours not already received are requested');
 assert.match(h.message,/0이 아님/);
 calls.length=0;clock+=5*60_000;const again=await feed.readRainHistory('48310');
 assert.equal(calls.length,0,'cached hours and the recently failed hour are not requested again');assert.equal(again.state,'partial');
 const gunsan=await feed.readRainHistory('52130');assert.match(gunsan.message,/AWS 지점 자료가 없어/,'all-missing station is unknown, not dry');
 assert.equal((await feed.readRainHistory('abc')).state,'error');
 assert.equal((await new NationalLiveFeed({key:()=>undefined,reserve:async()=>{},fetcher}).readRainHistory('48310')).state,'unlinked');
});
test('bars draw unknown hours as "?" with no height and colour heavy rain',()=>{
 const bars=rainHistoryBars([{at:'2026-11-01T08:00:00.000Z',rain:null,stations:0},{at:'2026-11-01T09:00:00.000Z',rain:0,stations:1},{at:'2026-11-01T10:00:00.000Z',rain:55,stations:1}]);
 assert.equal(bars[0].height,0);assert.equal(bars[0].rain,null);assert.equal(bars[1].height,0);assert.equal(bars[2].band,'extreme');assert.equal(bars[2].label,'19시');
 const s=syntheticRainHistory(55,now);assert.equal(s.points.length,12);assert.equal(s.points[11].rain,55);assert.match(s.message,/실제 관측이 아닙니다/);
});
test('forecast and river cards also open details, synthetic forecast is labelled and starts from the next-hour value',async()=>{
 const {syntheticForecast}=await import('../src/domain/rainHistory');const f=syntheticForecast(80,now);
 assert.equal(f.length,6);assert.equal(f[0].rain,80);assert.ok(Date.parse(f[0].at)>now);
 const panels=readFileSync('src/control/ControlPanels.tsx','utf8');
 assert.match(panels,/앞으로 6시간 보기/);assert.match(panels,/관측소 보기/);assert.match(panels,/실제 예보 아님/);assert.match(panels,/하천이 안전하다는 뜻이 아닙니다/);
 assert.match(readFileSync('src/Dashboard.tsx','utf8'),/river=\{synthetic\?undefined:liveData\?\.river\}/);
});
test('evidence cards open rain history and zone detail; both screens pass zones and location',()=>{
 const panels=readFileSync('src/control/ControlPanels.tsx','utf8');
 assert.match(panels,/최근 12시간 보기/);assert.match(panels,/구간 내용 보기/);assert.match(panels,/nonWeatherClosure/);assert.match(panels,/\/api\/national\/rain-history/);
 for(const f of ['src/Dashboard.tsx','src/control/ControlDemo.tsx'])assert.match(readFileSync(f,'utf8'),/<ControlEvidence[^\n]{0,200}zones=\{[^\n]{0,80}point=\{/);
 assert.match(readFileSync('server.ts','utf8'),/app\.get\('\/api\/national\/rain-history'/);
});
