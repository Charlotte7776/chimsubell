import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluateExperiment,reportMarkdown} from '../src/validation/evaluation';
import {pairedComparison,evaluationReadiness} from '../src/validation/comparison';
const demo=JSON.parse(await readFile(new URL('../public/data/validation-demo.json',import.meta.url),'utf8'));
const row=(id:string,truth:boolean|null,score:number|null,baselineScore:number|null,synthetic=false)=>({eventId:'TEST-ONLY',areaId:id,at:'2026-10-14T01:00:00Z',source:'unit-test-only',verified:truth!==null,truth,score,baselineScore,synthetic});
test('common comparison excludes unlabelled and unilateral judgements and reveals every excluded group',()=>{
  const r=pairedComparison([row('both',true,90,100),row('risk-only',true,90,null),row('baseline-only',false,null,0),row('none',true,null,null),row('unknown',null,0,0)],65,false);
  assert.equal(r.labeled,4);assert.equal(r.pairedSamples,1);assert.equal(r.rainpathOnly,1);assert.equal(r.baselineOnly,1);assert.equal(r.bothAbstained,1);assert.equal(r.rainpath.recall,1);assert.equal(r.rainpath.falsePositiveRate,null);
});
test('synthetic and real-mode comparison data remain separate',()=>{
  const rows=[row('a',true,90,100,false),row('b',true,0,0,true)];assert.equal(pairedComparison(rows,65,false).rainpath.recall,1);assert.equal(pairedComparison(rows,65,true).rainpath.recall,0);
});
test('zero common truth does not manufacture a zero accuracy or an improvement',()=>{
  const p=pairedComparison([row('unknown',null,90,100)],65,false);assert.equal(p.recallDifference,null);assert.equal(p.falsePositiveRateDifference,null);assert.equal(p.pairedSamples,0);
});
test('readiness without actual evidence lists the missing inputs instead of certifying safety',()=>{
  const r=evaluationReadiness([], [row('a',null,null,null)],0);assert.equal(r.counts.positive,0);assert.equal(r.counts.roads,0);assert.equal(r.certifiedSafety,false);assert.ok(r.missing.length>=6);assert.match(r.riskAccuracy,/未|미충족/);
});
test('a synthetic scenario cannot satisfy actual validation readiness',()=>{
  const r=evaluateExperiment(demo.bundle,demo.experiment);assert.equal(r.readiness.counts.actualSamples,0);assert.equal(r.readiness.counts.flood,0);assert.equal(r.readiness.counts.roads,0);assert.equal(r.pairedComparison.actual.pairedSamples,0);assert.ok(r.pairedComparison.synthetic.pairedSamples>0);
});
test('exported report contains readiness and fair comparison definitions',()=>{
  const text=reportMarkdown(evaluateExperiment(demo.bundle,demo.experiment));assert.match(text,/실자료 평가 준비 상태/);assert.match(text,/공통 판단 표본 비교/);assert.match(text,/전체 성능이 개선됐다고 주장하지 않습니다/);
});
