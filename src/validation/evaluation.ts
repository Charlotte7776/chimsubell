import { assessRisk, RISK_POLICY } from '../domain/risk';
import { evaluateLabels, eventLeadTime, type ValidationRow } from '../domain/replay';
import { pointInGeometry, validateGeometry } from './geometry';
import { inspectRouteCase, within } from './roadGraph';
import {pairedComparison,evaluationReadiness} from './comparison';
import { assertExperiment, DATA_VERSION, exactTime, type Evidence, type EvidenceBundle, type Experiment, type Sample, type Metric } from './schema';
import {assertEvidence} from './evidenceValidation';

function prediction(records:Evidence[],sample:Sample) {
  const at=Date.parse(sample.at);
  const observations=records.filter(r=>r.eventId===sample.eventId&&r.areaId===sample.areaId&&r.kind==='observation'&&r.timePrecision==='exact'&&r.verified&&r.startAt&&r.availableAt&&Date.parse(r.startAt)<=at&&Date.parse(r.availableAt)<=at);
  const latest=(metric:Metric)=>observations.filter(r=>r.metric===metric&&(metric!=='forecast1h'||(!!r.validAt&&Date.parse(r.validAt)>at&&Date.parse(r.validAt)<=at+3600_000)))
    .sort((a,b)=>Date.parse(b.startAt!)-Date.parse(a.startAt!)||Date.parse(b.availableAt!)-Date.parse(a.availableAt!)||(Date.parse(a.validAt??'')-Date.parse(b.validAt??'')))[0];
  const rain=latest('rain1h'),forecast=latest('forecast1h'),traffic=latest('trafficCoverage');
  const blocked=records.filter(r=>r.eventId===sample.eventId&&r.areaId===sample.areaId&&r.kind==='closure'&&r.verified&&within(r,at)&&r.availableAt&&Date.parse(r.availableAt)<=at);
  // The historical evaluator requires explicit rainfall semantics and release timestamps.
  // River levels stay out until provider-specific historical thresholds/basin assignment are verified.
  const risk=assessRisk({
    weather:{ok:!!rain,observedAt:rain?.startAt??undefined,currentRainfall:rain?.value??undefined,expectedRainfall1h:forecast?.value??undefined,forecastAt:forecast?.validAt,forecastIssuedAt:forecast?.startAt},
    river:{ok:false},
    traffic:{ok:traffic?.value===1,fetchedAt:traffic?.startAt??undefined,items:blocked.map(r=>({id:r.id,name:'수신 통제 '+r.id,type:'통제',lat:sample.location[1],lng:sample.location[0],description:r.source,severity:'blocked'}))},
  },at);
  const baselineScore=risk.factors?.find(f=>f.id==='rain')?.available?(rain!.value!>=30?100:0):null;
  return {risk,baselineScore,usedObservationIds:[rain,forecast,traffic].filter(Boolean).map(r=>r!.id),knownControlIds:blocked.map(r=>r.id)};
}

function truthFor(records:Evidence[],s:Sample) {
  const relevant=records.filter(r=>r.eventId===s.eventId&&r.areaId===s.areaId&&(r.kind==='flood'||r.kind==='dry')&&r.verified&&r.endAt&&within(r,Date.parse(s.at))&&pointInGeometry(s.location,r.geometry));
  const flood=relevant.some(r=>r.kind==='flood'),dry=relevant.some(r=>r.kind==='dry');
  return {truth:flood&&dry?null:flood?true:dry?false:null,conflict:flood&&dry,source:relevant.map(r=>r.source).join(' | ')};
}
export function assertBundle(bundle:EvidenceBundle) {
  if(bundle?.version!==DATA_VERSION||!Array.isArray(bundle.records)||!Array.isArray(bundle.rejected)||!Array.isArray(bundle.files))throw new Error('정규화된 rainpath-evidence-v1 자료가 필요합니다.');
  const ids=new Set<string>();
  for(const r of bundle.records) {
    assertEvidence(r);
    const key=JSON.stringify([r.kind,r.eventId,r.id]);if(ids.has(key))throw new Error('중복 정규화 레코드');ids.add(key);
  }
  for(const eventId of new Set(bundle.records.map(r=>r.eventId))) {
    const kinds=new Set(bundle.records.filter(r=>r.eventId===eventId).map(r=>r.synthetic));
    if(kinds.size>1)throw new Error('같은 사건 ID에 합성 자료와 실자료를 혼합할 수 없습니다: '+eventId);
  }
}
const ratio=(a:number,b:number)=>b?a/b:null;
const median=(values:number[])=>{const v=[...values].sort((a,b)=>a-b);return v.length?(v[Math.floor((v.length-1)/2)]+v[Math.ceil((v.length-1)/2)])/2:null;};
function summarize(rows:ValidationRow[],cutoff:number) {
  const base=evaluateLabels(rows,cutoff);
  return {...base,totalSamples:rows.length,unknownTruth:rows.filter(r=>r.truth===null).length,
    abstentionRate:ratio(rows.filter(r=>r.score===null).length,rows.length),
    labeledAbstentionRate:ratio(base.abstained,base.labeled),
    recallIncludingAbstentions:ratio(base.tp,base.tp+base.fn+base.abstainedPositive),
    falseDiscoveryRate:ratio(base.fp,base.tp+base.fp)};
}
export function evaluateExperiment(bundle:EvidenceBundle,experiment:Experiment) {
  assertBundle(bundle);assertExperiment(experiment);
  const details=experiment.samples.map(s=>{const p=prediction(bundle.records,s),t=truthFor(bundle.records,s);return {...s,at:exactTime(s.at)!,score:p.risk.score,baselineScore:p.baselineScore,truth:t.truth,verified:t.truth!==null,source:t.source,conflict:t.conflict,level:p.risk.level,coverage:p.risk.coverage,usedObservationIds:p.usedObservationIds,knownControlIds:p.knownControlIds,synthetic:bundle.records.some(r=>r.eventId===s.eventId&&r.synthetic)};});
  const officialRows=details.filter(r=>!r.synthetic),syntheticRows=details.filter(r=>r.synthetic);
  const leads=bundle.records.filter(r=>r.kind==='flood'&&r.verified&&r.timePrecision==='exact'&&r.startAt&&experiment.testEventIds.includes(r.eventId)).map(r=>{
    // Evaluate only points actually inside this incident footprint, and never unrelated areas.
    const rows=details.filter(s=>pointInGeometry(s.location,r.geometry));
    const minutes=eventLeadTime(rows,{eventId:r.eventId,areaId:r.areaId,onsetAt:r.startAt!,verified:true,source:r.source,lookbackMinutes:experiment.lookbackMinutes},experiment.cutoff);
    const same=rows.filter(s=>s.eventId===r.eventId&&s.areaId===r.areaId&&Date.parse(s.at)>=Date.parse(r.startAt!)-experiment.lookbackMinutes*60000&&Date.parse(s.at)<=Date.parse(r.startAt!));
    return {incidentId:r.id,eventId:r.eventId,synthetic:r.synthetic,minutes,windowSamples:same.length,status:minutes!==null?'alerted':same.length?'no_pre_onset_alert':'no_pre_onset_samples'};
  });
  const routes=experiment.routeCases.map(c=>inspectRouteCase(bundle.records,c));
  const routeSummary=(synthetic:boolean)=>{const rows=routes.filter(r=>r.synthetic===synthetic),selected=rows.filter(r=>r.detour);return {cases:rows.length,direct:rows.filter(r=>r.status==='direct').length,detour:rows.filter(r=>r.status==='detour').length,allBlocked:rows.filter(r=>r.status==='all_blocked').length,abstained:rows.filter(r=>r.status==='abstained').length,unavailable:rows.filter(r=>r.status==='unavailable').length,selected: selected.length,knownHazardMissRate:ratio(selected.filter(r=>r.retrospectiveKnownHazardMiss).length,selected.length)};};
  return {version:1,generatedAt:new Date().toISOString(),title:experiment.title,policy:RISK_POLICY.version,cutoff:experiment.cutoff,frozenAt:experiment.frozenAt,
    split:{train:experiment.trainEventIds,test:experiment.testEventIds},ingestion:{files:bundle.files,rejected:bundle.rejected.length,warnings:bundle.warnings,...(bundle.intake?{intake:bundle.intake}:{})},
    actual:summarize(officialRows,experiment.cutoff),synthetic:summarize(syntheticRows,experiment.cutoff),
    baseline:{definition:'현재 1시간 강수 30mm 이상 단순 기준(내부 비교 가설)',actual:summarize(officialRows.map(r=>({...r,score:r.baselineScore})),65),synthetic:summarize(syntheticRows.map(r=>({...r,score:r.baselineScore})),65)},
    pairedComparison:{actual:pairedComparison(details,experiment.cutoff,false),synthetic:pairedComparison(details,experiment.cutoff,true)},
    readiness:evaluationReadiness(bundle.records.filter(row=>experiment.testEventIds.includes(row.eventId)),details,routes.filter(row=>!row.synthetic).length),
    leadTime:{actualMedianMinutes:median(leads.filter(r=>!r.synthetic&&r.minutes!==null).map(r=>r.minutes!)),syntheticMedianMinutes:median(leads.filter(r=>r.synthetic&&r.minutes!==null).map(r=>r.minutes!)),incidents:leads},
    routeSummary:{actual:routeSummary(false),synthetic:routeSummary(true)},details,routes,
    byEvent:experiment.testEventIds.map(eventId=>({eventId,synthetic:bundle.records.some(r=>r.eventId===eventId&&r.synthetic),...summarize(details.filter(r=>r.eventId===eventId),experiment.cutoff)})),
    limitations:['실자료 정답이 없으면 성능 수치는 계산 불가(null)입니다. 합성 수치는 코드 동작 시험입니다.', '재현율은 판단한 표본 기준이며 판단 보류 양성을 포함한 재현율도 함께 보고합니다.', '오경보율 FP/(FP+TN), 경보 중 오류비율 FP/(TP+FP)를 구분합니다. 무제보는 비침수가 아닙니다.', '선행시간 중앙값은 감지한 사건만의 값입니다. 미감지·사전표본 없음 건수를 별도로 확인하세요.', '과거 수위 기준·유역 연결이 확인되지 않아 자동 평가에는 하천 요인을 넣지 않습니다.', '도로 결과는 제출된 노드 연결망·확인된 침수 도형 범위만 검사합니다. 경로 안전 인증이나 침수 예측 정확도가 아닙니다.']};
}
export type EvaluationReport=ReturnType<typeof evaluateExperiment>;
function reportMarkdownBody(r:EvaluationReport) {
  const pct=(v:number|null)=>v===null?'계산 불가':(v*100).toFixed(1)+'%';
  const metrics=(m:EvaluationReport['actual'])=>`| 표본 / 확인 라벨 | ${m.totalSamples} / ${m.labeled} |\n| 재현율(판단 표본) | ${pct(m.recall)} |\n| 재현율(보류 양성 포함) | ${pct(m.recallIncludingAbstentions)} |\n| 오경보율 FP/(FP+TN) | ${pct(m.falsePositiveRate)} |\n| 경보 중 오류비율 FP/(TP+FP) | ${pct(m.falseDiscoveryRate)} |\n| 판단 보류율(전체 표본) | ${pct(m.abstentionRate)} |\n| TP / FN / FP / TN | ${m.tp} / ${m.fn} / ${m.fp} / ${m.tn} |\n| 보류 양성 / 정답 미확인 | ${m.abstainedPositive} / ${m.unknownTruth} |`;
  return `# ${r.title}\n\n생성 ${r.generatedAt} · ${r.policy} · 임계값 ${r.cutoff}\n\n## 실자료 평가\n\n| 항목 | 결과 |\n|---|---|\n${metrics(r.actual)}\n\n경고 선행시간(감지 사건 중앙값): ${r.leadTime.actualMedianMinutes??'계산 불가'} 분\n\n## 합성 자료 동작 시험 (실제 정확도 아님)\n\n| 항목 | 결과 |\n|---|---|\n${metrics(r.synthetic)}\n\n## 단순 강수 기준과 비교\n\n${r.baseline.definition}. 아래 값은 실제 검증 결과와 합성 시험을 분리합니다.\n\n| 구분 | RainPath 재현율 | 단순 기준 재현율 | RainPath 오경보율 | 단순 기준 오경보율 |\n|---|---|---|---|---|\n| 실자료 | ${pct(r.actual.recall)} | ${pct(r.baseline.actual.recall)} | ${pct(r.actual.falsePositiveRate)} | ${pct(r.baseline.actual.falsePositiveRate)} |\n| 합성 시험 | ${pct(r.synthetic.recall)} | ${pct(r.baseline.synthetic.recall)} | ${pct(r.synthetic.falsePositiveRate)} | ${pct(r.baseline.synthetic.falsePositiveRate)} |\n\n서로 판단 가능한 표본과 보류율도 JSON 보고서에서 확인하세요. 합성 결과로 실제 개선을 주장하지 않습니다.\n\n## 도로 구간 검증\n\n${r.routes.map(c=>`- ${c.id}: ${c.status}, 제외 도로 ${c.blockedRoadIds.join(', ')||'없음'}, 선택 경로 사후 확인 위험중첩 ${c.selectedTruthHits.length}`).join('\n')||'평가 가능한 도로 시험 없음'}\n\n## 사건별 경고 선행시간\n\n${r.leadTime.incidents.map(i=>`- ${i.eventId}/${i.incidentId}: ${i.minutes??'계산 불가'} 분 (${i.status}, 사전표본 ${i.windowSamples})`).join('\n')||'확인된 발생시각 없음'}\n\n## 출처 및 제외\n\n정규화 제외 ${r.ingestion.rejected}행\n\n${r.ingestion.files.map(f=>`- ${f.file}: SHA256 ${f.sha256}`).join('\n')}\n\n## 해석 범위\n\n${r.limitations.map(s=>'- '+s).join('\n')}\n`;
}
export function reportMarkdown(r:EvaluationReport){
  const ready=r.readiness;
  const preparation=ready?`\n\n## 실자료 평가 준비 상태\n\n${ready.riskAccuracy} · ${ready.routeValidation}\n\n${ready.missing.map(item=>'- 필요한 자료: '+item).join('\n')}\n\n${ready.notice}\n`:'';
  const paired=r.pairedComparison;
  const comparison=paired?`\n\n## 공통 판단 표본 비교\n\n${paired.actual.definition}\n\n| 구분 | 공통 표본 | RainPath만 판단 | 단순 기준만 판단 | 둘 다 보류 |\n|---|---|---|---|---|\n${(['actual','synthetic'] as const).map(mode=>{const p=paired[mode];return `| ${mode==='actual'?'실자료':'합성 동작 시험'} | ${p.pairedSamples} | ${p.rainpathOnly} | ${p.baselineOnly} | ${p.bothAbstained} |`;}).join('\n')}\n\n공통 표본만의 결과로 전체 성능이 개선됐다고 주장하지 않습니다.\n`:'';
  return reportMarkdownBody(r)+preparation+comparison;
}
