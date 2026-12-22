import {observationTime} from '../domain/risk';
export type PilotCandidate={
 id:string;truth:'flood'|'dry'|'unknown';truthBasis:'observed'|'no_record'|'outside_polygon'|'low_rain'|'control'|'unknown';
 independentTruth:boolean;geometryVerified:boolean;scopeVerified:boolean;timeWindowVerified:boolean;
 truthWindow:{start:string;endExclusive:string}|null;decisionAt:string;synthetic:boolean;
 inputScopeVerified:boolean;inputObservedAt:string|null;inputAvailableAt:string|null;
 truthLineageIds:string[];inputLineageIds:string[];confirmedEventGroup:string|null;trainingEventGroups:string[];
};
export function screenPilotCandidate(c:PilotCandidate){
 const ids=(v:unknown)=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&!!x.trim()&&x===x.trim());
 if(!c||!['flood','dry','unknown'].includes(c.truth)||!['observed','no_record','outside_polygon','low_rain','control','unknown'].includes(c.truthBasis)||!['independentTruth','geometryVerified','scopeVerified','timeWindowVerified','synthetic','inputScopeVerified'].every(k=>typeof(c as any)[k]==='boolean')||!ids(c.truthLineageIds)||!ids(c.inputLineageIds)||!ids(c.trainingEventGroups))throw Error('INVALID_PILOT_CANDIDATE');
 const explicit=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)?observationTime(v):NaN;
 const reasons:string[]=[];const at=explicit(c.decisionAt),start=explicit(c.truthWindow?.start),end=explicit(c.truthWindow?.endExclusive);
 if(!c.id?.trim())reasons.push('missing_identity');
 if(c.synthetic)reasons.push('synthetic_not_actual_accuracy');
 if(c.truth==='unknown'||c.truthBasis!=='observed')reasons.push('explicit_observed_truth_required');
 if(!c.independentTruth||!c.truthLineageIds.length||c.truthLineageIds.some(id=>c.inputLineageIds.includes(id)))reasons.push('independent_truth_lineage_required');
 if(!c.geometryVerified||!c.scopeVerified)reasons.push('truth_geometry_and_scope_unverified');
 if(!c.timeWindowVerified||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)reasons.push('truth_window_unverified');
 if(!Number.isFinite(at)||!Number.isFinite(start)||!Number.isFinite(end)||at<start||at>=end)reasons.push('decision_outside_confirmed_truth_window');
 if(!c.inputScopeVerified)reasons.push('historical_input_scope_unverified');
 const observed=explicit(c.inputObservedAt),available=explicit(c.inputAvailableAt);
 if(!c.inputLineageIds.length||!Number.isFinite(observed)||!Number.isFinite(available)||!Number.isFinite(at)||observed>at||available>at||available<observed)reasons.push('causal_input_or_availability_unverified');
 if(!c.confirmedEventGroup||c.trainingEventGroups.includes(c.confirmedEventGroup))reasons.push('event_group_missing_or_training_leakage');
 return {id:c.id,eligible:reasons.length===0,reasons,truth:reasons.length?null:c.truth==='flood',operationalUseAllowed:false};
}
export function pilotMetrics(rows:Array<{truth:boolean|null;score:number|null}>,cutoff=65){
 if(!Number.isFinite(cutoff)||cutoff<0||cutoff>100||rows.some(r=>r.truth!==null&&typeof r.truth!=='boolean'||r.score!==null&&(!Number.isFinite(r.score)||r.score<0||r.score>100)))throw Error('INVALID_PILOT_METRICS');
 let tp=0,fn=0,fp=0,tn=0,abstainedPositive=0,abstainedNegative=0,unknownTruth=0;
 for(const r of rows){if(r.truth===null){unknownTruth++;continue;}if(r.score===null){if(r.truth)abstainedPositive++;else abstainedNegative++;continue;}if(r.score>=cutoff){if(r.truth)tp++;else fp++;}else if(r.truth)fn++;else tn++;}
 const ratio=(a:number,b:number)=>b?a/b:null;
 return {tp,fn,fp,tn,abstainedPositive,abstainedNegative,unknownTruth,recallDecided:ratio(tp,tp+fn),recallIncludingAbstainedPositive:ratio(tp,tp+fn+abstainedPositive),falsePositiveRate:ratio(fp,fp+tn),falseDiscoveryRate:ratio(fp,tp+fp),accuracyDecided:ratio(tp+tn,tp+fn+fp+tn)};
}
