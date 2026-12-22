import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {traceDirectedTurnTopology,reviewExpandedTurnSequence} from '../src/validation/turnTopology';
import {evaluateExperiment} from '../src/validation/evaluation';
import {DATA_VERSION,type EvidenceBundle,type Experiment} from '../src/validation/schema';

if(!process.argv[2]||!process.argv[3])throw new Error('이전 조사 폴더와 이번 조사 폴더 필요');
const prior=resolve(process.argv[2]),out=resolve(process.argv[3]);await mkdir(out,{recursive:true});
const json=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
const road=await json(join(out,'roads/turn-trace.json')),attributes=await json(join(out,'roads/geoje-node387-link-attributes.json'));
const previousRoad=await json(join(prior,'roads/road-semantics-audit.json'));
const previousLinks=(await json(join(prior,'roads/underpass-neighborhood-links.geojson'))).features.map((f:any)=>f.properties);
// Reproduce every diagnostic with the tested module, without scanning or
// contacting production again. Never promote a detour into a turn connector.
for(const t of road.details){const r=traceDirectedTurnTopology(t,attributes);assert.equal(r.found,t.directed.found);assert.equal(r.distanceM,t.directed.distanceM);assert.deepEqual(r.connectorIds,t.directed.connectorIds);t.directed=r;}
const expanded=previousRoad.pilot.connectorReview.filter((t:any)=>t.status==='expanded-candidate').map((t:any)=>({...t,...reviewExpandedTurnSequence(t,t.connectorIds,previousLinks),candidateDistanceM:t.distanceM}));
assert.equal(expanded.length,29);assert.ok(expanded.every((r:any)=>r.status==='review'&&!r.navigationAuthorized));
await writeFile(join(out,'roads/expanded-turn-sequence-review.json'),JSON.stringify({records:expanded,allRemainReview:true,liveEngineChanged:false},null,2));
await writeFile(join(out,'roads/turn-trace.json'),JSON.stringify(road,null,2));
const facility=await json(join(prior,'facility-evidence-audit.json'));
const worklist=facility.crosswalk.map((r:any)=>({
 shelterId:r.cacheId,name:r.name,address:r.cachedAddress,registeredCapacity:r.cachedRegisteredCapacity,
 designationMatched:r.references.some((ref:any)=>ref.sameNameAndRoadAddress),
 evidenceToObtain:{operation:null,remainingPlaces:null,entrance:null,access:null,checkedAt:null,expiresAt:null,source:null,sourceRecordId:null,identityConfirmedByProvider:false},
 publishable:false,missing:['실제 개방·폐쇄 및 유효기간','공식 출입구 좌표와 출입구 식별자','진입도로 접근·차단 여부','잔여 인원/자리 수와 확인시각(등록 정원과 별개)','원본 식별자·출처·자료 이용조건·시설 동일성 확인'],
}));
assert.equal(worklist.length,21);assert.ok(worklist.every((r:any)=>r.designationMatched&&r.evidenceToObtain.checkedAt===null&&r.evidenceToObtain.remainingPlaces===null&&!r.publishable));
await writeFile(join(out,'facility-operation-worklist.json'),JSON.stringify({version:'rainpath-facility-request-worklist-v1',meaning:'Local evidence-request worksheet, NOT an operator snapshot or current operation feed',records:worklist,quarantinedDesignationRows:facility.quarantined,currentOperatingEvidence:0,entrancesVerified:0,remainingPlacesVerified:0,productionChanged:false},null,2));
const sources=await json(join(out,'sources/manifest.json'));
const reference=sources.find((s:any)=>s.file==='su-yang-flood-history.pdf');assert.ok(reference&&!reference.fetchFailed);
const pdfBytes=await readFile(join(out,'sources/su-yang-flood-history.pdf'));assert.equal(createHash('sha256').update(pdfBytes).digest('hex'),reference.sha256);
const eventContexts=[
 {id:'geoje-suyang-20191002',dateRange:['2019-10-02','2019-10-02'],reportedDamage:'도로 및 상가 침수'},
 {id:'geoje-suyang-20200808',dateRange:['2020-08-08','2020-08-08'],reportedDamage:'도로 침수'},
 {id:'geoje-suyang-20200907',dateRange:['2020-09-07','2020-09-07'],reportedDamage:'도로 침수'},
 {id:'geoje-suyang-20240919-21',dateRange:['2024-09-19','2024-09-21'],reportedDamage:'도로 9.8ha 및 건물 13동 침수'},
].map(row=>({...row,areaDescription:'거제시 수양(해명)마을 사업 문서의 과거 피해현황',sourceUrl:reference.url,sourceSha256:reference.sha256,sourcePage:1,
 geometry:null,exactOnset:null,exactEnd:null,sourceFirstAvailableAt:null,nonFloodedInspection:null,admittedAsEvaluationTruth:false,
 reason:'Official narrative/aggregate confirms event context, but cannot define an incident footprint or the exact valid-time label. The project site is NOT the flood boundary.'}));
const press=sources.find((s:any)=>s.file==='geoje-20240921-response.html');
const pressText=await readFile(join(out,'sources/geoje-20240921-response.html'),'utf8');assert.ok(pressText.includes('도로 12개 구간')&&pressText.includes('2024.09.23'));
const history={eventContextCount:eventContexts.length,eventContexts,closureContext:{sourceUrl:press.url,sourceSha256:press.sha256,postedOn:'2024-09-23',reportedControlledSections:12,
  exactRoadIds:null,geometry:null,closureStart:null,closureRelease:null,admittedAsEvaluationTruth:false,reason:'Aggregate number does not identify 12 independent labelled road records; preventive closure is not proof of inundation.'},
 actualFloodLabels:0,actualDryLabels:0,exactClosureSegments:0,performanceEvaluationComplete:false,
 required:['관측·측량된 침수 면도형과 명시 좌표계','현장 점검으로 비침수 확인된 면도형·점검기간','침수 시작·종료 시각 또는 확인 가능한 시간범위','원자료 ID·단위·시간대·결측 코드·측정/추정 구분','관측/통제 자료 최초 이용가능시각과 버전','도로별 통제·해제 및 당시 도로망 대응','분석용 변환·활용 및 제출자료 수록 허용조건'],
 providerRequestChannel:'민관협력 지원 플랫폼을 통한 연계 요청만 준비. 새 기관 신청·메일 전송 없음'};
await writeFile(join(out,'historical-context-not-truth.json'),JSON.stringify(history,null,2));
// Empty real bundle, not fabricated geometry or synthetic truth. Exercise the
// existing evaluation path and assert that missing labels cannot produce scores.
const now=new Date().toISOString(),bundle:EvidenceBundle={version:DATA_VERSION,generatedAt:now,records:[],files:[],rejected:[],warnings:['공식 사건 설명은 별도 참조대장에만 보관. 평가 가능한 침수·비침수 정답과 사전 관측자료가 아직 없어 수치 산출 불가.']};
const experiment:Experiment={version:1,title:'거제 실자료 평가 준비 상태 - 정답 미확보',cutoff:65,frozenAt:now,trainEventIds:[],testEventIds:eventContexts.map(r=>r.id),samples:[],routeCases:[],lookbackMinutes:120};
const report=evaluateExperiment(bundle,experiment);assert.equal(report.actual.labeled,0);assert.equal(report.actual.recall,null);assert.equal(report.actual.falsePositiveRate,null);assert.equal(report.leadTime.actualMedianMinutes,null);assert.equal(report.synthetic.totalSamples,0);
await writeFile(join(out,'evaluation-empty-actual-bundle.json'),JSON.stringify(bundle,null,2));await writeFile(join(out,'evaluation-waiting-experiment.json'),JSON.stringify(experiment,null,2));await writeFile(join(out,'evaluation-readiness-report.json'),JSON.stringify(report,null,2));
await writeFile(join(out,'independent-checks.json'),JSON.stringify({checkedAt:now,passed:true,originalUnresolved:road.details.length,directedDetours:road.details.filter((t:any)=>t.directed.found).length,originalTurnsPromoted:0,reviewedExpandedSequences:expanded.length,confirmedCurrentFacilities:0,facilityWorklist:worklist.length,officialEventContexts:eventContexts.length,evaluationTruthAdmitted:0,realRecall:report.actual.recall,realFalsePositiveRate:report.actual.falsePositiveRate,productionChanged:false,soakChanged:false,authenticatedProviderCalls:0,formalRequestsSubmitted:0},null,2));
console.log(JSON.stringify({out,unresolved:road.details.length,expandedReviewed:expanded.length,worklist:worklist.length,eventContexts:eventContexts.length,truthRecords:0,actualMetrics:null,productionChanged:false,soakChanged:false}));
