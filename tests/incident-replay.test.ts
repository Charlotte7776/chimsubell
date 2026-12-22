import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {riverCandidates,warningCandidates,SEVERITY_LABEL,SOURCE_LABEL,type RiverIncidentObservation} from '../src/domain/incidentRules';
import {advanceReplay,buildReceptions,combineReplayCases,firstReception,osongRiverInput,replayBounds,receptionsThrough,type HistoricalBundle} from '../src/domain/incidentReplay';
import {verifiedRiverBasins} from '../src/server/riverBasins';
const read=(p:string)=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
const original=read('../public/data/incident-replay.v1.json');
const geoje=read('../public/data/geoje-replay.v1.json');
const bundle=combineReplayCases(original,geoje);
const osong=bundle.events.find(c=>c.id==='osong-2023')!;
const pohang=bundle.events.find(c=>c.id==='pohang-2022')!;
const input=()=>osongRiverInput(osong,osong.timeline.find(e=>e.at==='2023-07-15T06:40:00+09:00')!,bundle.sources)!;

test('Osong 06:40 elevation 29.02m reaches the documented control threshold and creates high candidate',()=>{
 const candidates=riverCandidates([input()],true);assert.equal(candidates.length,1);assert.equal(candidates[0].source,'river');assert.equal(candidates[0].severity,'high');assert.match(candidates[0].evidence,/해발수위 29.02 m/);assert.match(candidates[0].title,/통제 기준/);
 assert.equal(SOURCE_LABEL.river,'홍수통제소 수위·특보');assert.deepEqual(SEVERITY_LABEL,{high:'심각',medium:'주의',low:'참고'});
});
test('river notices produce medium advisory and high warning before the level crossing',()=>{
 const list=buildReceptions(osong,bundle.sources,'after').filter(r=>r.candidate.source==='river');assert.deepEqual(list.map(r=>[r.event.at,r.candidate.severity]),[['2023-07-14T17:20:00+09:00','medium'],['2023-07-15T04:10:00+09:00','high'],['2023-07-15T06:40:00+09:00','high']]);
});
test('replay site-link evidence never authorizes live reception or mutates the verified registry',()=>{
 assert.equal(riverCandidates([input()]).length,0);assert.equal(verifiedRiverBasins.length,0);
});
test('verified station catchment permits thresholds; missing/mismatched basin does not',()=>{
 const r:RiverIncidentObservation={...input(),scopeEvidence:{kind:'verified-station-catchment',stationId:input().stationId,status:'matched',basinId:'TEST-ONLY',sourceUrl:'https://www.hrfco.go.kr/'}};
 assert.equal(riverCandidates([r])[0]?.severity,'high');
 for(const scopeEvidence of [undefined,{...r.scopeEvidence,stationId:'wrong'},{...r.scopeEvidence,status:'unverified'},{...r.scopeEvidence,basinId:''},{...r.scopeEvidence,sourceUrl:'https://example.com/'}])assert.deepEqual(riverCandidates([{...r,scopeEvidence} as RiverIncidentObservation]),[]);
});
test('missing, invalid and mismatched water thresholds are excluded including notices',()=>{
 for(const patch of [{thresholds:{}},{thresholds:{control:NaN}},{thresholds:{control:0}},{thresholds:{attention:4,warning:2}},{thresholdEvidence:{...input().thresholdEvidence,stationId:'other'}},{thresholdEvidence:{...input().thresholdEvidence,datum:'gauge-m'}},{scopeEvidence:undefined}]){
  const row={...input(),...patch} as RiverIncidentObservation;assert.deepEqual(riverCandidates([row],true),[]);assert.deepEqual(riverCandidates([{...row,notice:{level:'홍수경보',command:'발령'}}],true),[]);
 }
});
test('attention boundary is medium; warning boundary and control boundary are high',()=>{
 const row={...input(),thresholds:{attention:20,warning:25,control:29.02}};
 assert.equal(riverCandidates([{...row,waterLevel:19.9}],true).length,0);
 assert.equal(riverCandidates([{...row,waterLevel:20}],true)[0]?.severity,'medium');
 assert.equal(riverCandidates([{...row,waterLevel:25}],true)[0]?.severity,'high');
});
test('Pohang typhoon warning creates high candidate and advisory creates medium',()=>{
 const warning={regionName:'포항',issuedAt:'2022-09-06T00:00:00+09:00',kind:'태풍',level:'경보',command:'발표'};
 assert.equal(warningCandidates([warning])[0]?.severity,'high');assert.match(warningCandidates([warning])[0].title,/태풍경보/);
 assert.equal(warningCandidates([{...warning,level:'주의보'}])[0]?.severity,'medium');
});
test('sea notices and release wording in command, kind or level are excluded',()=>{
 const w={regionName:'포항',issuedAt:'2022-09-06T00:00:00+09:00',kind:'태풍',level:'경보',command:'발표'};
 for(const patch of [{sea:true},{command:'해제'},{level:'경보 해제'},{kind:'태풍 해제'}])assert.deepEqual(warningCandidates([{...w,...patch}]),[]);
 for(const notice of [{level:'홍수경보',command:'해제'},{level:'홍수경보',command:'발령',sea:true}])assert.deepEqual(riverCandidates([{...input(),notice} as RiverIncidentObservation],true),[]);
});
test('before/after first high: Osong unchanged; Pohang gains midnight typhoon warning',()=>{
 assert.equal(firstReception(buildReceptions(osong,bundle.sources,'before'),undefined,true)?.event.at,'2023-07-14T12:10:00+09:00');
 assert.equal(firstReception(buildReceptions(osong,bundle.sources,'after'),undefined,true)?.event.at,'2023-07-14T12:10:00+09:00');
 assert.equal(firstReception(buildReceptions(pohang,bundle.sources,'before'),undefined,true)?.event.at,'2022-09-06T04:00:00+09:00');
 assert.equal(firstReception(buildReceptions(pohang,bundle.sources,'after'),undefined,true)?.event.at,'2022-09-06T00:00:00+09:00');
});
test('seek before an event removes its candidates without duplicates or future leakage',()=>{
 const list=buildReceptions(osong,bundle.sources,'after'),at=Date.parse('2023-07-15T06:40:00+09:00');
 assert.equal(receptionsThrough(list,at).filter(r=>r.candidate.source==='river').length,3);
 assert.equal(receptionsThrough(list,at-1).filter(r=>r.candidate.source==='river').length,2);
 assert.equal(new Set(list.map(r=>r.candidate.key)).size,list.length);
 assert.deepEqual(receptionsThrough(list,replayBounds(osong).start-1),[]);
});
test('unknown alert text never produces a reconstructed SMS or candidate',()=>{
 const c=bundle.events.find(e=>e.id==='seoul-2022')!;
 assert.equal(buildReceptions(c,bundle.sources,'after').filter(r=>r.candidate.source==='alert').length,0);
 assert.equal(c.timeline.find(e=>e.kind==='alert')?.alertText,null);
 const rain=buildReceptions(c,bundle.sources,'after').find(r=>r.candidate.source==='rain')!;
 assert.match(rain.candidate.title,/동작구 신대방동/);assert.doesNotMatch(rain.candidate.title,/관악구 60분/);
});
test('source URLs and uncertain/secondary flags survive merging without changing originals',()=>{
 const frozen=JSON.stringify(original);const result=combineReplayCases(original,geoje);assert.equal(JSON.stringify(original),frozen);
 assert.deepEqual(Object.fromEntries(Object.entries(result.sources).filter(([id])=>!id.startsWith('geoje-'))),original.sources);
 for(const c of original.events){const copy=result.events.find(e=>e.id===c.id)!;assert.deepEqual(copy.timeline,c.timeline);assert.deepEqual(copy.onset,c.onset);}
 assert.ok(buildReceptions(result.events.find(e=>e.id==='choryang-2020')!,result.sources,'after').find(r=>r.event.confidence==='secondary')?.needsReview);
});
test('both Geoje archives retain every frame and missing level with no invented historical criteria/onset',()=>{
 assert.equal(bundle.events.length,7);
 for(const c of bundle.events.filter(e=>e.archive)){const orig=geoje.events.find((e:any)=>e.id===c.id);assert.equal(c.timeline.length,orig.frames.length);assert.equal(c.onset,undefined);assert.deepEqual(buildReceptions(c,bundle.sources,'after'),[]);assert.deepEqual(c.timeline.map(e=>e.waterLevel),orig.frames.map((f:any)=>f.waterLevel));}
});
test('playback clock advances at x60/x600, clamps at end and never rewinds by negative elapsed time',()=>{
 assert.equal(advanceReplay(1000,1000,60,1e9),61000);assert.equal(advanceReplay(1000,1000,600,1e9),601000);assert.equal(advanceReplay(1000,1000,600,5000),5000);assert.equal(advanceReplay(1000,-100,600,5000),1000);
});
test('invalid timestamp, missing timezone and missing source are rejected',()=>{
 for(const patch of [{at:'bad'},{at:'2023-07-14T12:10:00'},{src:'unknown'}]){const b=structuredClone(original) as HistoricalBundle;Object.assign(b.events[0].timeline[0],patch);assert.throws(()=>combineReplayCases(b,geoje));}
});
