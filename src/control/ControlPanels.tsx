import React,{useEffect,useState} from 'react';
import {CloudRain,CloudSun,Waves,TriangleAlert,Database,Radio,Building2,ClipboardCheck,BookOpen,ShieldCheck,RotateCcw,FlaskConical,MessageSquare,ArrowUpRight,ChevronDown} from 'lucide-react';
import type {AIRiskAnalysis,LiveRiver,LiveWeather,MockData,RiskZone} from '../types';
import {ForecastHours} from '../components/ForecastHours';
import {RISK_POLICY,RISK_REFERENCES,nonWeatherClosure} from '../domain/risk';
import {ServiceGuide,LocationPrivacyGuide} from '../components/ServiceGuide';
import {alertRegionFor} from '../domain/officialAlertFeed';
import {rainHistoryBars,rainScaleMax,syntheticForecast,syntheticRainHistory,type RainHistoryPoint,type RainHistoryView} from '../domain/rainHistory';


const factorIcons={rain:CloudRain,forecast:CloudSun,river:Waves,traffic:TriangleAlert};
const kstHM=(iso?:string)=>{const t=Date.parse(iso??'');return Number.isFinite(t)?new Date(t+9*3600_000).toISOString().slice(5,16).replace('-','/').replace('T',' '):'시각 미확인';};
// 11-29 사용자 요청: '침수·통제 제보'를 누르면 어떤 구간인지, '현재 강수'를 누르면 최근 12시간 변화.
function ZoneDetail({zones,synthetic,label}:{zones:RiskZone[];synthetic:boolean;label?:string}){
 const flood=zones.filter(z=>!nonWeatherClosure(z)).sort((a,b)=>(a.severity==='blocked'?0:1)-(b.severity==='blocked'?0:1));const excluded=zones.length-flood.length;
 return <div className="control-factor-detail" data-detail="traffic"><h3>주변 침수·통제 제보 {flood.length}건 <small>차단 {flood.filter(z=>z.severity==='blocked').length} · {label??(synthetic?'가상 시연':'UTIC 돌발정보·확인된 위험 구간')}</small></h3>
  {flood.length?<ul>{flood.map(z=><li key={z.id} data-severity={z.severity??'warning'}><b>{z.severity==='blocked'?'차단':'주의'}</b><div><strong>{z.name}</strong><p>{z.description||'설명 없음'}</p><small>{z.type} · {z.source??(synthetic?'가상':'출처 미확인')} · {kstHM(z.observedAt)}{z.expiresAt?` ~ ${kstHM(z.expiresAt)}`:''}</small></div></li>)}</ul>:<p className="control-factor-empty">주변 5km에 침수·통제 제보가 없습니다. 통행이 안전하다는 뜻은 아닙니다.</p>}
  {excluded>0&&<p className="control-factor-foot">공사·사고·행사 등 침수와 무관한 통제 {excluded}건은 지도·경로에만 쓰고 여기서는 뺐습니다.</p>}</div>;
}
export type RealCaseEvidence={label:string;past:RainHistoryPoint[];next:RainHistoryPoint[];river?:LiveRiver};
function CaseBars({points,label}:{points:RainHistoryPoint[];label:string}){
 const bars=rainHistoryBars(points);
 return <div className="rain-history" data-cols={points.length===6?'6':undefined} role="img" aria-label={label+': '+bars.map(b=>`${b.label} ${b.rain===null?'미확인':b.rain+'mm'}`).join(', ')}>{bars.map(b=><div key={b.at} className="rain-history-col" data-missing={b.rain===null} data-band={b.band}><em>{b.rain===null?'?':b.rain}</em><i style={{height:b.height+'%'}}/><span>{b.label}</span></div>)}<div className="rain-history-line" style={{bottom:`calc(26px + 132px * ${(30/rainScaleMax(points)).toFixed(3)})`}}><span>30mm 매우 강한 비</span></div></div>;
}
function RainDetail({regionCode,current,synthetic,realCase}:{regionCode?:string;current:number|null;synthetic:boolean;realCase?:RealCaseEvidence}){
 if(realCase)return <div className="control-factor-detail" data-detail="rain"><h3>최근 12시간 강수 <small>실제 사례 · 기상청 ASOS 거제(294) 정시 1시간 강수</small></h3><CaseBars points={realCase.past} label="최근 12시간 강수"/><p className="control-factor-foot">{realCase.label}. 실제로 관측된 값입니다.</p></div>;
 return <RainDetailLive regionCode={regionCode} current={current} synthetic={synthetic}/>;
}
function RainDetailLive({regionCode,current,synthetic}:{regionCode?:string;current:number|null;synthetic:boolean}){
 const [view,setView]=useState<RainHistoryView|null>(synthetic?syntheticRainHistory(current??0,Date.now()):null);const [error,setError]=useState('');
 useEffect(()=>{if(synthetic){setView(syntheticRainHistory(current??0,Date.now()));return;}if(!regionCode){setError('조회 지역의 시·군·구를 확인하지 못했습니다.');return;}
  const c=new AbortController();setView(null);setError('');
  fetch('/api/national/rain-history?code='+encodeURIComponent(regionCode),{signal:c.signal}).then(r=>r.ok?r.json():Promise.reject()).then(v=>setView(v)).catch(e=>{if(e?.name!=='AbortError')setError('강수 기록을 불러오지 못했습니다. 비가 없다는 뜻이 아닙니다.');});
  return()=>c.abort();},[regionCode,synthetic,current]);
 const bars=view?rainHistoryBars(view.points):[];
 return <div className="control-factor-detail" data-detail="rain"><h3>최근 12시간 강수 <small>{synthetic?'가상 시나리오 값 · 실제 관측 아님':'기상청 AWS 정시 1시간 강수 · 시·군·구 안 지점 중 최대'}</small></h3>
  {error?<p className="control-factor-empty">{error}</p>:!view?<p className="control-factor-empty" role="status">기상청 기록을 불러오는 중…</p>:<>
   <div className="rain-history" role="img" aria-label={'최근 12시간 강수: '+bars.map(b=>`${b.label} ${b.rain===null?'미확인':b.rain+'mm'}`).join(', ')}>{bars.map(b=><div key={b.at} className="rain-history-col" data-missing={b.rain===null} data-band={b.band}><em>{b.rain===null?'?':b.rain}</em><i style={{height:b.height+'%'}}/><span>{b.label}</span></div>)}<div className="rain-history-line" style={{bottom:`calc(26px + 132px * ${(30/rainScaleMax(view.points)).toFixed(3)})`}}><span>30mm 매우 강한 비</span></div></div>
   <p className="control-factor-foot">{view.message}{!synthetic&&' · 위 \'현재 강수\'는 5km 격자 실황이라 값이 다를 수 있습니다.'}</p></>}</div>;
}
// 11-29 사용자 요청(2차): '다음 1시간 강수'·'인근 하천'도 누르면 내용.
function ForecastDetail({weather,expected,synthetic,realCase}:{weather?:LiveWeather;expected:number|null;synthetic:boolean;realCase?:RealCaseEvidence}){
 if(realCase)return <div className="control-factor-detail" data-detail="forecast"><h3>그 뒤 6시간 <small>실제 사례 · 사후 관측(ASOS 거제) · 점수에 넣지 않음</small></h3><CaseBars points={realCase.next} label="그 뒤 6시간 실제 강수"/><p className="control-factor-foot">{realCase.label}. 당시 기상청 예보 기록은 확보하지 못해 위험 점수에서 뺐고, 그 뒤 실제로 내린 비는 참고로만 보여 줍니다.</p></div>;
 const bars=synthetic?rainHistoryBars(syntheticForecast(expected??0,Date.now())):[];
 return <div className="control-factor-detail" data-detail="forecast"><h3>앞으로 6시간 예보 <small>{synthetic?'가상 시나리오 값 · 실제 예보 아님':'기상청 초단기예보 · 시간당 강수량'}</small></h3>
  {synthetic?<><div className="rain-history" data-cols="6" role="img" aria-label={'앞으로 6시간 가상 예보: '+bars.map(b=>`${b.label} ${b.rain}mm`).join(', ')}>{bars.map(b=><div key={b.at} className="rain-history-col" data-band={b.band}><em>{b.rain}</em><i style={{height:b.height+'%'}}/><span>{b.label}</span></div>)}</div><p className="control-factor-foot">가상 시나리오에서 만든 값입니다. 실제 예보가 아닙니다.</p></>
  :<div className="control-forecast-detail"><ForecastHours weather={weather}/><p className="control-factor-foot">예보는 실측보다 불확실해 위험 단계를 한 단계 낮게 반영합니다. '강한 비' 같은 범주형 예보는 수치 막대를 그리지 않습니다.</p></div>}</div>;
}
function RiverDetail({river,detail,level,synthetic}:{river?:LiveRiver;detail:string;level?:number;synthetic:boolean}){
 const t=river?.thresholds;const rows:[string,number|null|undefined][]=[['관심',t?.attention],['주의',t?.warning],['경계',t?.alarm],['심각',t?.severe]];
 return <div className="control-factor-detail" data-detail="river"><h3>인근 하천 관측 <small>{synthetic?'가상 시연 · 실제 관측 아님':'홍수통제소 수위 관측'}</small></h3>
  {synthetic?<dl className="control-river-dl"><div><dt>가상 수위</dt><dd>{level??'—'} m</dd></div><div><dt>점수 반영</dt><dd>제외 · 유역 근거 부족 예시</dd></div></dl>
  :!river?.ok?<p className="control-factor-empty">가까운 수위 관측소 자료를 받지 못했습니다. 하천이 안전하다는 뜻이 아닙니다.</p>
  :<><dl className="control-river-dl"><div><dt>관측소</dt><dd>{river.stationName??'미확인'}{river.riverName?` · ${river.riverName}`:''}</dd></div><div><dt>거리</dt><dd>{Number.isFinite(river.distanceKm)?`${river.distanceKm} km`:'미확인'}</dd></div><div><dt>현재 수위</dt><dd>{Number.isFinite(river.waterLevel)?`${river.waterLevel} m`:'미확인'}{river.status?` · ${river.status==='안전'?'관심 수위 미만':river.status==='위험'?'심각':river.status}`:''}</dd></div><div><dt>관측 시각</dt><dd>{kstHM(river.observedAt)}</dd></div></dl>
   <div className="control-river-levels">{rows.map(([k,v])=><span key={k} data-hit={Number.isFinite(v)&&Number.isFinite(river.waterLevel)&&river.waterLevel!>=v!}><b>{k}</b>{Number.isFinite(v)?`${v} m`:'미확인'}</span>)}</div></>}
  <p className="control-factor-foot">{detail}</p>
  {!synthetic&&river?.sourceUrl&&<p className="control-factor-foot"><a href={river.sourceUrl} target="_blank" rel="noreferrer">관측 출처 열기 ↗</a></p>}</div>;
}
type Open='rain'|'forecast'|'river'|'traffic';
// 11-30 Codex UI 상의: '자료 충족 55%'인데 왜 100점인지 안 보였다 → 반영한 근거·가중치와 평균 방식을 숫자 바로 아래 한 줄로.
export function calcNoteText(risk:AIRiskAnalysis){
 const used=(risk.factors??[]).filter(f=>f.available&&f.score!==null);
 const parts=used.map(f=>`${f.label} ${Math.round(f.weight*100)}%(${Math.round(f.score!)}점)`).join(' + ');
 const river=(risk.factors??[]).find(f=>f.id==='river'&&!f.available&&/심각|경계/.test(f.value));
 const head=risk.score===null||risk.level==='판단 보류'
  ?`반영할 근거가 부족해(${parts||'없음'} · 가중치 합 ${risk.coverage??0}%) 점수를 내지 않고 판단을 보류합니다.`
  :`반영한 근거 ${parts} → 가중치 합 ${risk.coverage??0}% 안에서 평균 ${risk.score}점.`;
 return head+(river?` 하천 '${/심각/.test(river.value)?'심각':'경계'}'은 평균에서 빼고 최소 위험 단계에 반영합니다.`:'');
}
function CalcNote({risk}:{risk:AIRiskAnalysis}){return <p className="control-calc-note"><b>계산</b> {calcNoteText(risk)}</p>;}
export function ControlEvidence({risk,synthetic=false,onMore,zones=[],point,currentRain=null,weather,river,riverLevel,expectedRain=null,realCase}:{risk:AIRiskAnalysis;synthetic?:boolean;onMore:()=>void;zones?:RiskZone[];point?:{lat:number;lng:number};currentRain?:number|null;weather?:LiveWeather;river?:LiveRiver;riverLevel?:number;expectedRain?:number|null;realCase?:RealCaseEvidence}){
 const [open,setOpen]=useState<Open|null>(null);const regionCode=point?alertRegionFor(point)?.code:undefined;const riverDetail=risk.factors?.find(f=>f.id==='river')?.detail??'';
 return <section className="control-evidence desk-card"><header><div><h2><ClipboardCheck/>왜 위험한가요?</h2><p>{realCase?`실제 사례 기록(${realCase.label})을 지금 판단식에 적용한 결과`:synthetic?'가상 입력을 기존 판단식에 적용한 결과':'수신된 자료의 판단 반영 상태'}</p></div><span className="control-tag">자료 충족 {risk.coverage??0}%</span></header><CalcNote risk={risk}/><div className="control-factor-grid">{(risk.factors??[]).map(f=>{const Icon=factorIcons[f.id]??Database;const observedButExcluded=!f.available&&f.value.includes('점수 제외');const expandable=f.id==='rain'||f.id==='traffic'||f.id==='forecast'||f.id==='river';const body=<><Icon size={27}/><span>{f.label}</span><strong>{f.value}</strong><small>{f.available?`환산 ${f.score===null?"—":Math.round(f.score)}점 · 가중치 ${Math.round(f.weight*100)}%`:observedButExcluded?(f.id==='forecast'?'당시 예보 없음 · 사후 관측은 계산 제외':'관측 수신 · 유역 근거 없어 계산 제외'):f.id==='river'&&f.value.includes('표준유역 참고')?'가중평균 제외 · 경계·심각 수위는 최소 위험 단계에 반영':'근거 부족 · 계산 제외'}</small>{observedButExcluded&&<p className="control-factor-note">{f.detail}</p>}<div className="control-factor-track"><i style={{width:(f.score??0)+'%'}}/></div>{expandable&&<em className="control-factor-more">{({rain:'최근 12시간 보기',forecast:realCase?'그 뒤 6시간 보기':'앞으로 6시간 보기',river:'관측소 보기',traffic:'구간 내용 보기'} as Record<string,string>)[f.id]}<ChevronDown size={14}/></em>}</>;
  const toggle=()=>setOpen(o=>o===f.id?null:f.id as Open);
  return expandable?<article key={f.id} data-factor={f.id} data-available={f.available} data-open={open===f.id||undefined} title={f.detail} role="button" tabIndex={0} aria-expanded={open===f.id} onClick={toggle} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}}}>{body}</article>:<article key={f.id} data-factor={f.id} data-available={f.available} title={f.detail}>{body}</article>;})}</div>
  {open==='traffic'&&<ZoneDetail zones={zones} synthetic={synthetic&&!realCase} label={realCase?'실제 사례 · 당시 거제시·홍수통제소 재난문자':undefined}/>}{open==='rain'&&<RainDetail regionCode={regionCode} current={currentRain} synthetic={synthetic} realCase={realCase}/>}
  {open==='forecast'&&<ForecastDetail weather={weather} expected={expectedRain} synthetic={synthetic} realCase={realCase}/>}{open==='river'&&<RiverDetail river={realCase?.river??river} detail={riverDetail} level={riverLevel} synthetic={synthetic&&!realCase?.river}/>}
  <footer><p>보조지수 <strong>{risk.score??'—'}점</strong> · 침수 확률·공식 경보가 아닙니다.</p><button onClick={onMore}>판단 기준·검증 범위 <ArrowUpRight size={16}/></button></footer></section>;
}
export function ControlSources({data,caseLabel}:{data:MockData;caseLabel?:string}){
 // 11-29 실제 사례 재현(2026년 8월 거제): 표의 값은 당시 기록이다.
 if(caseLabel){const rows=[
  {icon:CloudRain,title:'강수 관측',provider:'기상청 ASOS 거제(294)',use:'반영 (강수 35%)',tone:'on',value:`${data.weather.currentRainfall} mm/h`,detail:'정시 1시간 강수 · 당시 기록'},
  {icon:CloudSun,title:'다음 1시간',provider:'기상청 ASOS 거제(294)',use:'반영 (예보 25%)',tone:'on',value:`${data.weather.expectedRainfall1h} mm`,detail:'당시 예보 기록이 없어 실제로 내린 다음 1시간 값'},
  {icon:Waves,title:'하천 수위',provider:'낙동강홍수통제소 · 독봉교',use:'경계·심각일 때만 단계 올림',tone:'ref',value:`${data.weather.riverLevel} m`,detail:'관심 2 · 주의 2.4 · 경계 2.7 · 심각 3.07 m · 표준유역 참고'},
  {icon:TriangleAlert,title:'도로 침수·통제',provider:'거제시·홍수통제소 재난문자',use:'반영 (도로 20%)',tone:'on',value:`${data.riskZones.length}곳`,detail:'재난문자 속 장소(카카오 좌표) · 당시 UTIC 기록은 확보 못 함'},
  {icon:Building2,title:'임시주거시설',provider:'행정안전부',use:'대피 안내에 사용 · 점수 미반영',tone:'ref',value:`등록 ${data.shelters.length}곳`,detail:'당시 개방·빈자리 기록 없음'},
  {icon:MessageSquare,title:'시민 제보·CCTV',provider:'—',use:'시연',tone:'off',value:'가상',detail:'당시 시민 제보·CCTV 판독 기록이 없어 시연 자료'},
 ] as const;
 return <section className="desk-card desk-source-detail control-sources"><div className="desk-card-heading"><div><h2>데이터 현황 <span className="control-tag synthetic">실제 사례 기록</span></h2><p>{caseLabel} · 지금 수신되는 자료가 아닙니다.</p></div><Database size={20}/></div>
  <div className="desk-source-table-wrap"><table className="desk-source-table"><thead><tr><th>자료</th><th>기관</th><th>위험 판단 반영</th><th>내용</th></tr></thead><tbody>{rows.map(s=><tr key={s.title}><th scope="row"><s.icon size={15}/>{s.title}</th><td>{s.provider}</td><td><span className="desk-source-use" data-use={s.tone}>{s.use}</span></td><td><b>{s.value}</b> · {s.detail}</td></tr>)}</tbody></table></div>
  <p className="desk-source-note">근거: 기상청 ASOS 시간 자료, 낙동강홍수통제소 10분 수위, 2026년 8월 거제 재난문자 원문. 당시 실제 수신 지연과 기상청 예보 기록은 확보하지 못했습니다.</p></section>;}
 const sources=[
  {tone:'rain',icon:CloudRain,title:'강수 관측·예보',value:`${data.weather.currentRainfall} mm/h · 다음 1시간 ${data.weather.expectedRainfall1h} mm`,state:'가상 정상',detail:'T+00분 입력 → 강수·예보 요인 반영'},
  {tone:'river',icon:Waves,title:'하천 수위',value:`${data.weather.riverLevel} m`,state:'가상 참고',detail:'기준수위·유역 근거 부족 예시 → 점수 제외'},
  {tone:'road',icon:TriangleAlert,title:'도로 침수·통제',value:`가상 위험지점 ${data.riskZones.length}건`,state:'가상 정상',detail:'T+02분 입력 → 주변 위험정보 반영'},
  {tone:'facility',icon:Building2,title:'임시주거시설',value:`시연 시설 ${data.shelters.length}곳`,state:'가상 정상',detail:'정원 예시만 제공 · 개방·빈자리·출입구 미확인'},
  {tone:'radar',icon:Radio,title:'강수 레이더',value:'영상·격자 미제공',state:'가상 지연',detail:'지연 처리 예시 → 판단·지도 강수 면적에 사용 안 함'},
  {tone:'report',icon:MessageSquare,title:'재난문자',value:'훈련용 안내 1건',state:'가상 안내',detail:'문자 발송·실제 특보 아님 · 위험점수 반영 안 함'},
 ];
 // 11-24 사용자 요청: 실데이터 '데이터 수신 현황' 표와 같은 틀(자료·기관·시각·상태·판단 반영·내용). 값은 전부 가상.
 const meta:Record<string,{provider:string;at:string;use:string;tone:'on'|'off'|'ref'}>={rain:{provider:'기상청',at:'T+00분',use:'반영 (강수 35%·예보 25%)',tone:'on'},river:{provider:'홍수통제소',at:'T+00분',use:'제외 · 유역 근거 부족 예시',tone:'off'},road:{provider:'UTIC',at:'T+02분',use:'반영 (도로 20%)',tone:'on'},facility:{provider:'행정안전부',at:'T+00분',use:'대피 안내에 사용 · 점수 미반영',tone:'ref'},radar:{provider:'기상청 API허브',at:'지연',use:'참고만 · 점수 미반영',tone:'ref'},report:{provider:'행정안전부',at:'T+05분',use:'점수 미반영 · 훈련용',tone:'ref'}};
 return <section className="desk-card desk-source-detail control-sources"><div className="desk-card-heading"><div><h2>데이터 수신 현황 <span className="control-tag synthetic">전부 가상 예시</span></h2><p>선택 지역: {data.userLocation.address} · 수신과 위험점수 반영은 서로 다른 지표입니다.</p></div><Database size={20}/></div>
  <div className="desk-source-table-wrap"><table className="desk-source-table"><thead><tr><th>자료</th><th>기관</th><th>관측·수신 시각</th><th>수신 상태</th><th>위험 판단 반영</th><th>내용</th></tr></thead><tbody>{sources.map(s=>{const m=meta[s.tone];return <tr key={s.title}><th scope="row"><s.icon size={15}/>{s.title}</th><td>{m.provider}</td><td>{m.at}</td><td><span className={`desk-source-status ${s.state==='가상 지연'?'stale':'received'}`}>{s.state}</span></td><td><span className="desk-source-use" data-use={m.tone}>{m.use}</span></td><td><b>{s.value}</b> · {s.detail}</td></tr>;})}</tbody></table></div>
  <p className="desk-source-note">T+는 시나리오 경과 시점입니다. 실제 기관 API의 연결·수신 성공을 검증한 화면이 아닙니다. 전국 보관 시설은 대피시설 메뉴에서 별도로 확인합니다.</p></section>;
}
export {ControlReviews} from './ControlReviews';
export function ControlMore(){return <section className="control-more">
 <div className="control-more-intro"><BookOpen size={30}/><div><h2>설명과 검증은 필요할 때</h2><p>상황판은 판단에 집중하고, 기준·출처·운영 도구는 여기서 확인합니다.</p></div></div>
 {/* 11-24 개선안 9: 이용 안내 / 운영 도구 / 발표 도구 세 묶음으로 */}
 <h3 className="control-more-group">이용 안내 <small>판단 기준 · 사용법 · 개인정보</small></h3>
 <details className="desk-card control-more-card"><summary data-tone="amber"><ClipboardCheck/>판단 기준과 검증 범위</summary><div><p>{RISK_POLICY.version} · 공식 경보를 대신하지 않는 보조지수입니다.</p><ul><li>강수·예보·하천·도로 자료의 시각과 적용 범위를 먼저 확인합니다.</li><li>가중치: 강수 35%, 예보 25%, 하천 20%, 도로 20%. 근거 부족 항목은 제외합니다.</li><li>강한 비·통제 신호에는 최소 위험단계를 적용합니다. 자료 부족을 안전으로 바꾸지 않습니다.</li><li>실제 침수·비침수 독립 표본을 통한 정확도·안전성 검증은 아직 완료되지 않았습니다.</li></ul><details><summary>공식 참고 자료와 전체 조건</summary>{RISK_REFERENCES.slice(0,3).map(r=><p key={r.id}><a href={r.url} target="_blank" rel="noreferrer">{r.label} ↗</a><br/>{r.detail}</p>)}</details></div></details>
 <details className="desk-card control-more-card"><summary data-tone="blue"><BookOpen/>이용 가이드</summary><div><ServiceGuide/></div></details>
 <details className="desk-card control-more-card"><summary data-tone="green"><ShieldCheck/>위치·개인정보 안내</summary><div><LocationPrivacyGuide/></div></details>
 <h3 className="control-more-group">운영 도구 <small>운영자 인증 필요</small></h3>
 <div className="control-tool-grid"><a className="desk-card" data-tone="purple" href="/operations?mode=live"><ClipboardCheck size={28}/><h3>실제 시민 제보 검토</h3><p>인증 없이 여는 제보 화면은 합성 시연입니다. 실제 자료 조회·수정은 운영 인증이 필요합니다.</p><span>운영자 인증 화면 ↗</span></a><a className="desk-card" data-tone="teal" href="/validation"><Database size={28}/><h3>자료 수용·검증</h3><p>좌표·시각·단위·출처를 검사해 잘못된 자료가 판단에 섞이는 것을 막습니다.</p><span>품질 담당자용 도구 열기 ↗</span></a><a className="desk-card" data-tone="blue" href="/operations?tools=resources"><ShieldCheck size={28}/><h3>시설·공식 도형 관리</h3><p>대피시설 개방·접근 확인과 공식 침수·통제 도형을 등록·철회합니다.</p><span>관리 화면 열기 ↗</span></a></div>
 {/* 11-29 정리: 아래 접힌 '발표 도구'(시연 지역)와 이름이 겹쳐 '과거 사건'으로 바꿨다. */}
 <h3 className="control-more-group">과거 사건 <small>실제 기록 7건</small></h3>
 <div className="control-tool-grid"><a className="desk-card" data-tone="blue" href="/incident-replay"><RotateCcw size={28}/><h3>과거 사건 재생</h3><p>오송·초량·포항 등 실제 사건 기록 5건과 거제 관측 2건을 시간 순서대로 다시 틀어, 지금 규칙이 언제 반응하는지 봅니다. 상단 데이터 모드에서도 열 수 있습니다.</p><span>과거 사건 재생 열기 ↗</span></a></div>
 </section>;}
