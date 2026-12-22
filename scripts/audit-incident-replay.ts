// Local, deterministic retrospective audit. Does not import stores or providers.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {buildReceptions,combineReplayCases,firstReception,durationLabel} from '../src/domain/incidentReplay';
const bundle=combineReplayCases(JSON.parse(fs.readFileSync(new URL('../public/data/incident-replay.v1.json',import.meta.url),'utf8')),JSON.parse(fs.readFileSync(new URL('../public/data/geoje-replay.v1.json',import.meta.url),'utf8')));
const results=bundle.events.map(c=>{
 const before=buildReceptions(c,bundle.sources,'before'),after=buildReceptions(c,bundle.sources,'after');
 const summary=(list:ReturnType<typeof buildReceptions>)=>{
  const high=firstReception(list,undefined,true),river=firstReception(list,'river'),control=list.find(r=>r.candidate.source==='river'&&r.candidate.title.includes('통제 기준'));
  return {firstIntake:firstReception(list)?.event.at??null,firstHigh:high?.event.at??null,firstRiver:river?.event.at??null,firstRiverHigh:firstReception(list,'river',true)?.event.at??null,firstControlLevel:control?.event.at??null,
   timeDifference:high&&c.onset?durationLabel(Date.parse(c.onset.at)-Date.parse(high.event.at)):null,total:list.length,throughReference:c.onset?list.filter(r=>Date.parse(r.event.at)<=Date.parse(c.onset!.at)).length:null};
 };
 return {id:c.id,title:c.title,timelineRows:c.timeline.length,onset:c.onset??null,before:summary(before),after:summary(after),candidateSources:after.map(r=>({at:r.event.at,sourceId:r.event.src,sourceUrl:r.source.url,source:r.candidate.source,severity:r.candidate.severity,needsReview:r.needsReview,confidence:r.event.confidence??null})),gaps:c.gaps};
});
const target=process.argv[2];if(!target)throw Error('출력 JSON 경로를 지정하세요.');
fs.writeFileSync(resolve(target),JSON.stringify({generatedAt:new Date().toISOString(),claim:'공개 기록 시각에 현재 규칙을 소급 적용한 계산. 예측 정확도·실제 성과 아님.',results},null,2));
console.log(JSON.stringify(results.map(r=>({id:r.id,before:r.before,after:r.after})),null,2));
