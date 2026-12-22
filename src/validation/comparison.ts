import type {Evidence} from './schema';
import {evaluateLabels,type ValidationRow} from '../domain/replay';
export type ComparisonRow=ValidationRow&{baselineScore:number|null;synthetic:boolean};
export function pairedComparison(rows:ComparisonRow[],cutoff:number,synthetic:boolean){
  const labeled=rows.filter(row=>row.synthetic===synthetic&&row.verified&&row.truth!==null);
  const finite=(score:number|null)=>score!==null&&Number.isFinite(score);
  const common=labeled.filter(row=>finite(row.score)&&finite(row.baselineScore));
  const rainpath=evaluateLabels(common,cutoff),baseline=evaluateLabels(common.map(row=>({...row,score:row.baselineScore})),65);
  const delta=(a:number|null,b:number|null)=>a===null||b===null?null:a-b;
  return {labeled:labeled.length,pairedSamples:common.length,rainpathOnly:labeled.filter(row=>finite(row.score)&&!finite(row.baselineScore)).length,
    baselineOnly:labeled.filter(row=>!finite(row.score)&&finite(row.baselineScore)).length,bothAbstained:labeled.filter(row=>!finite(row.score)&&!finite(row.baselineScore)).length,
    rainpath,baseline,recallDifference:delta(rainpath.recall,baseline.recall),falsePositiveRateDifference:delta(rainpath.falsePositiveRate,baseline.falsePositiveRate),
    definition:'확인된 동일 정답 표본 중 두 방식이 모두 판단한 공통 표본만 비교합니다. 제외·보류 건수도 함께 공개하며 보류 성능은 전체 표본 지표에서 확인합니다.'};
}
export function evaluationReadiness(records:Evidence[],rows:ComparisonRow[],actualRouteCases:number){
  const actual=records.filter(row=>!row.synthetic&&row.verified),samples=rows.filter(row=>!row.synthetic),labeled=samples.filter(row=>row.verified&&row.truth!==null);
  const exact=actual.filter(row=>row.timePrecision==='exact'&&row.startAt);
  const counts={actualSamples:samples.length,labeled:labeled.length,positive:labeled.filter(row=>row.truth===true).length,negative:labeled.filter(row=>row.truth===false).length,
    flood:exact.filter(row=>row.kind==='flood'&&row.endAt).length,dry:exact.filter(row=>row.kind==='dry'&&row.endAt).length,
    observations:exact.filter(row=>row.kind==='observation'&&row.availableAt).length,roads:exact.filter(row=>row.kind==='road'&&row.availableAt).length,
    closures:exact.filter(row=>row.kind==='closure'&&row.availableAt).length,actualRouteCases};
  const missing:string[]=[];
  if(!counts.actualSamples)missing.push('실자료 평가 표본·사건 설정');
  if(!counts.positive)missing.push('확인된 침수 정답과 위치·발생시각');
  if(!counts.negative)missing.push('현장 점검으로 확인된 비침수 정답과 확인시각');
  if(!counts.observations)missing.push('당시 수신 가능한 관측값·단위·수신시각');
  if(!counts.roads)missing.push('당시 도로 구간·노드 연결·방향 자료');
  if(!counts.closures)missing.push('당시 도로 통제 이력 또는 통제목록 완전성 근거');
  if(!counts.actualRouteCases)missing.push('실자료 직접경로·우회경로·차단 평가 사례');
  return {counts,missing,riskAccuracy:counts.positive&&counts.negative&&counts.observations?'자료 검토 후 지표 산출 가능':'실측 정확도 산출 요건 미충족',
    routeValidation:counts.roads&&counts.actualRouteCases?'제공 도로망 범위 검토 가능':'실자료 경로 검증 요건 미충족',
    certifiedSafety:false,notice:'이 목록은 평가 준비 상태입니다. 자료 품질 인증·침수 예측 정확도·통행 안전성을 보증하지 않습니다.'};
}
