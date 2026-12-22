import React,{useEffect,useMemo,useRef,useState} from 'react';
import { assertBundle,evaluateExperiment, reportMarkdown, type EvaluationReport } from './evaluation';
import {assertExperiment,type EvidenceBundle,type Experiment} from './schema';
import {RequestSession} from '../services/requestSession';
import { positions } from './geometry';
import { within } from './roadGraph';
import './validation.css';
import './intake-a11y.css';
const pct=(v:number|null)=>v===null?'계산 불가':(v*100).toFixed(1)+'%';
const download=(name:string,text:string,type:string)=>{const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
export function ValidationWorkspace(){
  const [bundle,setBundle]=useState<EvidenceBundle|null>(null),[experiment,setExperiment]=useState<Experiment|null>(null),[report,setReport]=useState<EvaluationReport|null>(null),[actual,setActual]=useState<EvaluationReport|null>(null);
  const [error,setError]=useState(''),[mode,setMode]=useState<'actual'|'synthetic'>('actual'),[selected,setSelected]=useState(0),[audit,setAudit]=useState<any>(null),[busy,setBusy]=useState(false);
  const inputSessions=useRef({data:new RequestSession(),experiment:new RequestSession()}),revision=useRef(0);
  useEffect(()=>{let active=true;const initial=revision.current,controller=new AbortController();Promise.all(['/data/validation-demo.json','/data/validation-actual.json','/data/data-audit.json'].map(path=>fetch(path,{signal:controller.signal}).then(r=>{if(!r.ok)throw new Error('준비 파일 없음');return r.json();}))).then(([demo,real,check])=>{if(active&&initial===revision.current){setBundle(demo.bundle);setExperiment(demo.experiment);setReport(demo.report);setActual(real);setAudit(check);}}).catch(()=>{if(active&&initial===revision.current)setError('검증 준비 파일이 없습니다. prepare:validation과 audit:data를 실행해 주세요.');});return()=>{active=false;controller.abort();revision.current++;inputSessions.current.data.invalidate();inputSessions.current.experiment.invalidate();};},[]);
  const current=mode==='actual'?actual:report,metrics=current?.[mode];
  const visibleRoutes=current?.routes.filter(r=>r.synthetic===(mode==='synthetic'))??[];
  const result=visibleRoutes[selected]??visibleRoutes[0];
  const load=async(file:File|undefined,kind:'data'|'experiment')=>{
    if(!file)return;
    const sessions=inputSessions.current; sessions[kind].invalidate();const request=sessions[kind].begin();revision.current++;
    setReport(null);setActual(null);setAudit(null);setBusy(false);setError('');setSelected(0);
    if(kind==='data')setBundle(null);else setExperiment(null);
    try{
      if(file.size>20*1024*1024)throw new Error('브라우저 검토 파일은 20MB까지입니다. 큰 자료는 명령줄에서 검증하세요.');
      let json:any;try{json=JSON.parse(await file.text());}catch{throw new Error('JSON 파일 형식을 확인하세요. 이전 입력은 이번 파일 대신 사용하지 않습니다.');}
      if(kind==='data')assertBundle(json);else assertExperiment(json);
      if(request.isCurrent()){if(kind==='data')setBundle(json);else setExperiment(json);}
    }catch(e){if(request.isCurrent())setError(e instanceof Error?e.message:'파일 읽기 실패');}
    finally{request.dispose();}
  };
  const run=()=>{if(!bundle||!experiment)return;const version=revision.current;setBusy(true);setError('');setTimeout(()=>{if(version!==revision.current)return;try{const r=evaluateExperiment(bundle,experiment);setReport(r);setSelected(0);if(r.actual.totalSamples){setActual(r);setMode('actual');}else setMode('synthetic');}catch(e){setError(e instanceof Error?e.message:'자료 검증 실패');setReport(null);setActual(null);}finally{if(version===revision.current)setBusy(false);}},30);};
  return <main className="validation-page"><header><div><p className="lab-eyebrow">RAINPATH / EVIDENCE LAB</p><h1>자료부터 결과까지, 검증을 남기다.</h1><p>거제 시범지역 · 당시 수신 가능한 정보로 계산하고 확인된 침수 기록과 비교합니다.</p></div><nav><a href="/dashboard">관제웹</a><a href="/replay">과거 관측</a><a href="/demo">연속 시연</a></nav></header>
    <div className="lab-notice">기본 제공 실자료에는 침수 정답이 없습니다. 가져온 자료의 검증·출처 표기를 반드시 확인하세요. 합성 시험의 성능을 실제 정확도로 사용하지 않습니다.</div>
    <section className="lab-card"><div className="lab-heading"><h2>검증 자료 가져오기</h2><span>파일은 이 브라우저에서만 처리</span></div><p>SHP·GeoJSON·CSV는 자료 수용 명령으로 정규화한 후 가져오세요. 원본 좌표계·출처·발생시각·수신시각을 확인하며 잘못된 행은 별도 보관합니다.</p>
      <div className="lab-import"><label>1. 정규화 자료 (normalized.json)<input type="file" accept=".json" onChange={e=>void load(e.target.files?.[0],'data')}/></label><label>2. 평가 설정 (experiment.json)<input type="file" accept=".json" onChange={e=>void load(e.target.files?.[0],'experiment')}/></label><button disabled={busy||!bundle||!experiment} onClick={run}>{busy?'검증 중…':'검증 실행'}</button></div>
      {error&&<p role="alert" className="lab-error">{error}</p>}
      <small>명령: npm run validate:data -- --manifest manifest.json --experiment experiment.json --out 결과폴더</small>
    </section>
    <div className="lab-tabs" role="group" aria-label="검증 자료 구분"><button aria-pressed={mode==='actual'} onClick={()=>setMode('actual')} className={mode==='actual'?'active':''}>확보 실자료</button><button aria-pressed={mode==='synthetic'} onClick={()=>setMode('synthetic')} className={mode==='synthetic'?'active':''}>합성 동작 시험</button><span>{mode==='actual'?'실제 성능 평가 가능성':'임의 생성 사건 · 실재 침수 정확도 아님'}</span></div>
    <p role="status" aria-live="polite" className="lab-run-state">{busy?'자료 검증 중입니다.':current?`${mode==='actual'?'실자료':'합성 동작 시험'} 결과를 표시합니다. 정답 미확보 시 정확도는 계산하지 않습니다.`:'자료와 평가 설정을 확인해 주세요.'}</p>
    {mode==='actual'&&current?.readiness&&<section className="lab-card"><div className="lab-heading"><h2>실자료 검증 준비 상태</h2><span>정답을 임의 생성하지 않습니다</span></div><p><strong>{current.readiness.riskAccuracy}</strong> · {current.readiness.routeValidation}</p><p>침수 확인 표본 {current.readiness.counts.positive}개 · 비침수 확인 표본 {current.readiness.counts.negative}개 · 실자료 도로 구간 {current.readiness.counts.roads}개</p><ul>{current.readiness.missing.map(item=><li key={item}>{item}</li>)}</ul><small>{current.readiness.notice}</small></section>}
    {current&&metrics&&<><section className="lab-metrics">{[['재현율 · 판단 표본',pct(metrics.recall)],['재현율 · 보류 포함',pct(metrics.recallIncludingAbstentions)],['오경보율',pct(metrics.falsePositiveRate)],['판단 보류율',pct(metrics.abstentionRate)]].map(([label,value])=><article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
      <section className="lab-card"><div className="lab-heading"><h2>{current.title}</h2><div><button onClick={()=>download('RainPath-report.json',JSON.stringify(current,null,2),'application/json')}>JSON 저장</button><button onClick={()=>download('RainPath-report.md',reportMarkdown(current),'text/markdown')}>보고서 저장</button></div></div>
      <p>전체 {metrics.totalSamples.toLocaleString()}개 표본 · 확인 라벨 {metrics.labeled}개 · 정답 미확인 {metrics.unknownTruth.toLocaleString()}개</p><p>경고 선행시간(감지 사건 중앙값): {(mode==='actual'?current.leadTime.actualMedianMinutes:current.leadTime.syntheticMedianMinutes)??'계산 불가'} 분 · 누락·사전표본 없음은 아래 사건별 기록에 별도 표시</p>
      <div className="lab-table" role="region" aria-label="사건별 검증 표, 좌우 이동 가능" tabIndex={0}><table><caption>사건별 {mode==='actual'?'실자료':'합성 시험'} 집계</caption><thead><tr><th scope="col">사건</th><th scope="col">TP</th><th scope="col">FN</th><th scope="col">FP</th><th scope="col">TN</th><th scope="col">보류 양성</th></tr></thead><tbody>{current.byEvent.filter(e=>e.synthetic===(mode==='synthetic')).map(e=><tr key={e.eventId}><th scope="row">{e.eventId}</th><td>{e.tp}</td><td>{e.fn}</td><td>{e.fp}</td><td>{e.tn}</td><td>{e.abstainedPositive}</td></tr>)}</tbody></table></div>
      {current.baseline&&<p>단순 강수 기준(30mm/h 이상) 비교: 재현율 {pct(current.baseline[mode].recall)} · 오경보율 {pct(current.baseline[mode].falsePositiveRate)}. 같은 사건·표본으로 비교하며 개선 여부는 실자료 검증 후 판단합니다.</p>}
      {current.pairedComparison&&<details><summary>두 방식의 공통 판단 표본 비교</summary><p>{current.pairedComparison[mode].definition}</p><p>공통 표본 {current.pairedComparison[mode].pairedSamples}개 · RainPath만 판단 {current.pairedComparison[mode].rainpathOnly}개 · 단순 기준만 판단 {current.pairedComparison[mode].baselineOnly}개 · 둘 다 보류 {current.pairedComparison[mode].bothAbstained}개</p><p>공통 표본 재현율: RainPath {pct(current.pairedComparison[mode].rainpath.recall)} · 단순 기준 {pct(current.pairedComparison[mode].baseline.recall)}. 전체 표본의 보류율과 함께 해석해야 합니다.</p></details>}
      {current.leadTime.incidents.filter(i=>i.synthetic===(mode==='synthetic')).map(i=><p key={i.incidentId}>발생 기록 {i.incidentId} · 선행시간 {i.minutes??'계산 불가'}분 · {i.status} · 사전 표본 {i.windowSamples}개</p>)}
      <details><summary>평가 정의·해석 범위</summary>{current.limitations.map(t=><p key={t}>{t}</p>)}</details></section></>}
    {!!visibleRoutes.length&&bundle&&<section className="lab-card"><div className="lab-heading"><h2>도로 구간별 교차 검사</h2><select aria-label="도로 검증 사례" value={selected} onChange={e=>setSelected(Number(e.target.value))}>{visibleRoutes.map((r,i)=><option value={i} key={r.id}>{r.id} · {r.status}</option>)}</select></div><p>직접경로·우회경로·전면차단을 동일 노드망에서 비교합니다. {mode==='synthetic'?'합성 도로 동작 시험입니다.':'가져온 실자료의 도로 구간을 검사합니다.'} 알려진 위험과 겹치지 않았다는 결과가 실제 통행 안전성을 보증하지 않습니다.</p>{result&&<><RoadCheckMap bundle={bundle} result={result}/><p><strong>결과: {result.status}</strong> · 차단 도로 {result.blockedRoadIds.join(', ')||'없음'} · 선택 경로의 사후 위험 중첩 {result.selectedTruthHits.length}구간</p><div className="lab-table" role="region" aria-label="도로 구간 위험 대조 표, 좌우 이동 가능" tabIndex={0}><table><caption>도로 구간별 위험 대조</caption><thead><tr><th scope="col">도로 ID</th><th scope="col">당시 수신 위험</th><th scope="col">사후 확인 위험</th></tr></thead><tbody>{result.roadChecks.map(r=><tr key={r.roadId}><th scope="row">{r.roadId}</th><td>{r.knownHits.join(', ')||'미확인'}</td><td>{r.truthHits.join(', ')||'미확인'}</td></tr>)}</tbody></table></div></>}</section>}
    {mode==='actual'&&audit&&<section className="lab-card"><div className="lab-heading"><h2>원본·가공자료 감사</h2><span>{audit.integrity.filter((r:any)=>r.match).length}/{audit.integrity.length} 파일 해시 일치</span></div>{audit.findings.map((f:any,i:number)=><p key={i} className={f.severity==='warning'?'lab-error':''}>{f.finding}</p>)}</section>}
    <footer>RainPath 검증실 · 임계값 {current?.cutoff??65} · 정책 {current?.policy??'불러오는 중'} · 원본 자료와 검증 기록은 바탕화면 공모전 폴더에 보관</footer>
  </main>;
}
function RoadCheckMap({bundle,result}:{bundle:EvidenceBundle;result:EvaluationReport['routes'][number]}) {
  const at=Date.parse(result.at),roadIds=new Set(result.roadChecks.map(r=>r.roadId));
  const records=bundle.records.filter(r=>r.eventId===result.eventId&&(r.kind==='road'?roadIds.has(r.id):['flood','closure'].includes(r.kind)&&r.verified&&within(r,at)));
  const points=records.flatMap(r=>positions(r.geometry));
  if(!points.length)return null;
  const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
  const xy=(p:number[])=>[40+(p[0]-minX)/(maxX-minX||.01)*720,330-(p[1]-minY)/(maxY-minY||.01)*290];
  const line=(coords:number[][])=>coords.map(p=>xy(p).join(',')).join(' ');
  const path=(g:any):string=>g.type==='Polygon'?g.coordinates.map((ring:number[][])=>'M'+line(ring).replace(/ /g,' L')+'Z').join(' '):g.type==='MultiPolygon'?g.coordinates.map((coordinates:any)=>path({type:'Polygon',coordinates})).join(' '):'';
  return <div className="road-check-map"><svg viewBox="0 0 800 380" role="img" aria-label="제공 도로망과 침수 도형의 좌표 교차 검토도"><rect width="800" height="380" fill="#eef4f6"/>{records.map(r=>r.geometry.type==='Polygon'||r.geometry.type==='MultiPolygon'?<path key={r.id} d={path(r.geometry)} fill="#df584b" fillRule="evenodd" fillOpacity=".18" stroke="#cf544b"/>:r.geometry.type==='LineString'?<polyline key={r.id} points={line(r.geometry.coordinates)} fill="none" stroke={r.kind==='road'?'#a0afbf':'#d65242'} strokeWidth={r.kind==='road'?4:8}/>:null)}{result.direct&&<polyline points={line(result.direct.coordinates)} fill="none" stroke="#d4932c" strokeWidth="5" strokeDasharray="8 5"/>}{result.detour&&<polyline points={line(result.detour.coordinates)} fill="none" stroke="#187969" strokeWidth="6"/>}<text x="35" y="365" fill="#385265">주황: 직접경로 · 초록: 선택 후보 · 빨강: 사후 확인 위험도형 · 배경도로지도 아님</text></svg></div>;
}
