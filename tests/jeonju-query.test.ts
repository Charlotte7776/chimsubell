import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {QUERY_LOCATION_PRESETS} from '../src/domain/queryLocations';
import {liveReceptionReducer,initialReception} from '../src/domain/liveReception';
import {assessRisk} from '../src/domain/risk';
import {currentLiveValues} from '../src/domain/livePresentation';

test('Jeonju has one shared public query point, not a GPS or full-city claim',()=>{
 const p=QUERY_LOCATION_PRESETS.jeonju;
 assert.equal(p.label,'전주시');assert.match(p.name,/일대 기준 조회 지점/);
 assert.ok(p.lat>35.7&&p.lat<36&&p.lng>127&&p.lng<127.3);
 for(const file of ['src/components/LocationPicker.tsx','src/Dashboard.tsx'])assert.match(readFileSync(file,'utf8'),/queryLocations/);
 assert.deepEqual([QUERY_LOCATION_PRESETS.geoje.lat,QUERY_LOCATION_PRESETS.geoje.lng],[34.8806,128.6211]);
});
test('changing from Geoje to Jeonju discards old metrics and late Geoje packets',()=>{
 const at=new Date().toISOString(),geoje={...QUERY_LOCATION_PRESETS.geoje,address:'합성 거제'},jeonju={...QUERY_LOCATION_PRESETS.jeonju,address:'합성 전주'};
 let state=liveReceptionReducer(initialReception,{type:'begin',generation:1,location:geoje});
 const event={type:'source' as const,source:'weather' as const,data:{ok:true,observedAt:at,currentRainfall:0},at};
 state=liveReceptionReducer(state,{type:'update',generation:1,event});
 state=liveReceptionReducer(state,{type:'begin',generation:2,location:jeonju});
 assert.equal(state.snapshot?.location.lat,jeonju.lat);assert.equal(state.snapshot?.weather.ok,false);assert.equal(state.snapshot?.weather.currentRainfall,undefined);
 assert.equal(liveReceptionReducer(state,{type:'update',generation:1,event}),state);
});
test('the common app/dashboard projection retains real zero, missing values and strong-rain response',()=>{
 const now=Date.parse('2026-10-18T12:00:00Z'),at=new Date(now).toISOString();
 const weather={ok:true,observedAt:at,currentRainfall:50,expectedRainfall1h:1,forecastAt:new Date(now+3600000).toISOString()},river={ok:false},traffic={ok:true,fetchedAt:at,items:[]};
 const risk=assessRisk({weather,river,traffic},now);assert.equal(risk.level,'경계');assert.ok(risk.score!>=75);
 const snapshot={location:{...QUERY_LOCATION_PRESETS.jeonju,address:'합성 전주'},weather,river,traffic,shelters:{ok:false},radar:{ok:false},updatedAt:at};
 assert.equal(currentLiveValues(snapshot,now).weather.currentRainfall,50);
 assert.ok(Number.isNaN(currentLiveValues({...snapshot,weather:{ok:false}},now).weather.currentRainfall));
 assert.equal(currentLiveValues({...snapshot,weather:{...weather,currentRainfall:0}},now).weather.currentRainfall,0);
});
