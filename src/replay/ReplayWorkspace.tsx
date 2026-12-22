import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, Pause, Play, RotateCcw, SkipBack, SkipForward, Waves, ShieldCheck, FlaskConical, History } from 'lucide-react';
import { evaluateFrame, synthetic2019, trainingRoute } from '../domain/replay';
import type { ReplayBundle, ReplayFrame, ReviewFacility } from '../domain/replay';
import { ReviewMap } from './ReviewMap';
import './replay.css';
import { assessRisk, RISK_REFERENCES } from '../domain/risk';

const time = (s: string) => new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const value = (v: number | null) => v === null ? '미확보' : String(v);
export function ReplayWorkspace() {
  const [bundle, setBundle] = useState<ReplayBundle | null>(null), [loadError, setLoadError] = useState(''), [retry, setRetry] = useState(0);
  const query=useMemo(()=>new URLSearchParams(window.location.search),[]);
  const [eventId, setEventId] = useState(()=>query.get('event')??'geoje-2026'), [index, setIndex] = useState(0), [playing, setPlaying] = useState(false), [step, setStep] = useState(6), [retrospective, setRetrospective] = useState(false);
  const [selected, setSelected] = useState<ReviewFacility | null>(null), [search, setSearch] = useState(''), [tab, setTab] = useState<'map' | 'validation'>(()=>query.get('tab')==='validation'?'validation':'map');
  const [layers, setLayers] = useState({ shelter: true, underpass: true, water: true, rain: true });
  const onSelect = useCallback((f: ReviewFacility) => setSelected(f), []);
  useEffect(() => {
    const controller = new AbortController(); setLoadError('');
    fetch('/data/geoje-replay.v1.json', { signal: controller.signal }).then(r => { if (!r.ok) throw new Error('보존 자료를 불러오지 못했습니다.'); return r.json(); }).then(data => {
      if (data.version !== 1 || !data.events?.length || !data.facilities?.length) throw new Error('자료 형식을 확인해 주세요.');
      setBundle(data);
    }).catch(e => { if (e.name !== 'AbortError') setLoadError(e.message); });
    return () => controller.abort();
  }, [retry]);
  const events = useMemo(() => bundle ? [...bundle.events, synthetic2019()] : [], [bundle]);
  const event = events.find(e => e.id === eventId) ?? events[0];
  useEffect(() => {
    if (!playing || !event) return;
    const timer = window.setInterval(() => setIndex(i => Math.min(event.frames.length - 1, i + step)), 1000);
    return () => window.clearInterval(timer);
  }, [playing, step, event]);
  useEffect(() => { if (event && index >= event.frames.length - 1) setPlaying(false); }, [index, event]);
  useEffect(() => { const pause = () => { if (document.hidden) setPlaying(false); }; document.addEventListener('visibilitychange', pause); return () => document.removeEventListener('visibilitychange', pause); }, []);
  const riskTimeline = useMemo(() => event && bundle ? event.frames.map(f => evaluateFrame(event, f, bundle.thresholds, retrospective)) : [], [event, bundle, retrospective]);
  const facilityList = useMemo(() => bundle?.facilities.filter(f => layers[f.kind] && (f.name + f.address).includes(search)) ?? [], [bundle, layers, search]);
  if (!bundle || !event) return <main className="replay-loading"><History size={32}/><h1>과거 호우 검증실</h1><p role="status">{loadError || '보존된 관측자료를 불러오고 있어요.'}</p>{loadError && <button onClick={() => setRetry(n => n + 1)}>다시 불러오기</button>}<a href="/dashboard">실시간 대시보드로</a></main>;
  const frame = event.frames[Math.min(index, event.frames.length - 1)], risk = riskTimeline[index], synthetic = event.kind === 'synthetic';
  const transitions = riskTimeline.slice(0, index + 1).map((r, i) => ({ ...r, i })).filter((r, i, list) => i === 0 || r.level !== list[i - 1].level).reverse();
  const route = synthetic ? trainingRoute(frame) : null;
  const peakIndex = event.frames.reduce((best, f, i, all) => (f.waterLevel ?? -Infinity) > (all[best].waterLevel ?? -Infinity) ? i : best, 0);
  const changeEvent = (id: string) => { setPlaying(false); setEventId(id); setIndex(0); setRetrospective(false); setSelected(null); };
  const seek = (i: number) => { setPlaying(false); setIndex(Math.max(0, Math.min(event.frames.length - 1, i))); };
  const download = () => {
    const result = { eventId: event.id, kind: event.kind, sourceAsOf: bundle.sourceAsOf, retrospective, generatedAt: new Date().toISOString(),
      claim: '재생 계산 기록. 실제 침수 예측 정확도·공식 경보·경로 안전성의 검증 결과가 아님',
      frames: event.frames.slice(0, index + 1).map((f, i) => ({ ...f, risk: riskTimeline[i] })) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `${event.id}-replay-audit.json`; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="replay-shell">
    <header className="replay-header"><a href="/dashboard"><ArrowLeft size={18}/>실시간 대시보드</a><strong>RainPath <span>Replay Lab</span></strong><a href="/">시민 앱</a></header>
    <main className="replay-main">
      <div className="replay-heading"><div><p className="replay-kicker">GEOJE / 고현·장평 시범지역</p><h1>과거를 되짚고, 판단을 검증하다.</h1><p>관측 기록, 규칙의 반응, 아직 모르는 정보를 한 화면에서.</p></div><span className={'replay-mode ' + (synthetic ? 'synthetic' : '')}>{synthetic ? <FlaskConical size={18}/> : <History size={18}/>}{synthetic ? '2019 가상 훈련' : '과거 관측 재생'}</span></div>
      <section className="replay-controls" aria-label="호우 재생 제어"><label>사건 선택<select value={event.id} onChange={e => changeEvent(e.target.value)}>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label><label>재생 속도<select value={step} onChange={e => setStep(Number(e.target.value))}><option value={1}>10분 / 초</option><option value={6}>1시간 / 초</option><option value={36}>6시간 / 초</option></select></label><button onClick={download}><Download size={17}/>현재까지 계산 기록</button></section>
      <div className={'replay-notice ' + (synthetic ? 'training-notice' : '')}><strong>{synthetic ? '가상 데이터 · 실제 재난 알림 아님' : '보존 관측값 · 당시 공식 경보 이력 아님'}</strong><span>{synthetic ? event.notes[0] : '수신 지연과 당시 기준 미확인. 현재 지도·시설 목록을 겹쳐 보여주며 당시 도로·시설을 복원한 것은 아닙니다.'} 외부 알림·GPS·실제 길안내는 실행하지 않습니다.</span></div>
      <nav className="replay-tabs" aria-label="재생실 보기"><button aria-pressed={tab === 'map'} onClick={() => setTab('map')}>상황 재생·시설 검토</button><button aria-pressed={tab === 'validation'} onClick={() => setTab('validation')}>검증 근거·진행 상태</button></nav>
      <section className="replay-clock"><div className="replay-clock-top"><div><span>재생 시각 · KST</span><strong>{frame.at.slice(0, 4)}년 {time(frame.at)}</strong></div><div className="replay-transport"><button aria-label="10분 뒤로" onClick={() => seek(index - 1)} disabled={index === 0}><SkipBack size={18}/></button><button className="replay-play" onClick={() => { if (index === event.frames.length - 1) setIndex(0); setPlaying(!playing); }}>{playing ? <Pause size={18}/> : <Play size={18}/>} {playing ? '일시정지' : '재생'}</button><button aria-label="10분 앞으로" onClick={() => seek(index + 1)} disabled={index === event.frames.length - 1}><SkipForward size={18}/></button><button aria-label="처음으로" onClick={() => seek(0)}><RotateCcw size={17}/></button></div></div><input type="range" min={0} max={event.frames.length - 1} value={index} onChange={e => seek(Number(e.target.value))} aria-label="과거 호우 재생 시각" aria-valuetext={time(frame.at)}/><div className="replay-clock-labels"><span>{time(event.frames[0].at)}</span><button disabled={!event.frames.some(f => f.waterLevel !== null)} onClick={() => seek(peakIndex)}>수위 최고 시각으로 (사후 탐색)</button><span>{time(event.frames.at(-1)!.at)}</span></div></section>
      {tab === 'map' ? <>
      <section className="replay-stats"><article className={(risk.score ?? 0) >= 65 ? 'replay-stat-alert' : ''}><span>규칙 계산 · {synthetic ? '가상' : retrospective ? '소급 가정' : '엄격 재현'}</span><strong>{risk.level}<small>{risk.score === null ? '점수 미산출' : `${risk.score} / 100`}</small></strong><p>자료 충족 {risk.coverage}% · 침수 확률 아님</p></article><article><span><Waves size={16}/> 독봉교 {synthetic ? '가상' : '관측'} 수위</span><strong>{value(frame.waterLevel)}<small>{frame.waterLevel !== null ? 'm' : ''}</small></strong><p>관측소 기준 수위 · 도로 침수심 아님</p></article><article><span>{synthetic ? '가상 시간당 강수' : '구천댐 RF 원자료'}</span><strong>{value(synthetic ? frame.rainfall1h : frame.gucheonMm)}<small>{synthetic ? 'mm/h' : 'mm'}</small></strong><p>{synthetic ? '훈련 입력 · 실제 관측 아님' : '누적 방식 미확인 · 점수 미반영'}</p></article><article><span>{synthetic ? '가상 도로 상태' : '연초댐 RF 원자료'}</span><strong>{synthetic ? frame.blocked === null ? '미수신' : frame.blocked ? '통제' : '훈련상 정상' : value(frame.yeonchoMm)}<small>{synthetic ? '' : 'mm'}</small></strong><p>{synthetic ? '임의 구간 · 실제 통제 아님' : '범위 밖 관측소 · 점수 미반영'}</p></article></section>
      {!synthetic && <label className="replay-assumption"><input type="checkbox" checked={retrospective} onChange={e => { setPlaying(false); setRetrospective(e.target.checked); }}/><span><strong>현재 수위 기준을 과거에 대입해 보기</strong>연구용 가정입니다. 당시 기준·유역 관련성·수신 지연이 검증되지 않았으며 공식 경보가 아닙니다.</span></label>}
      <div className="replay-grid"><section className="replay-card replay-map-card"><div className="replay-card-heading"><h2>시설 검토 지도</h2><span>현재 목록 · 역사 지도 아님</span></div><div className="replay-layer-controls">{([['shelter', '임시주거시설 21'], ['underpass', '지하차도 후보 5'], ['water', '독봉교'], ['rain', '강수관측소 2']] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={layers[key]} onChange={e => setLayers({ ...layers, [key]: e.target.checked })}/>{label}</label>)}</div><ReviewMap facilities={facilityList} selected={selected} onSelect={onSelect} frame={frame} synthetic={synthetic}/><div className="replay-map-legend"><span className="teal">● 임시주거시설</span><span className="amber">● 지하차도 근사 위치</span><span className="blue">● 관측소</span><span className="red">● 좌표 확인 필요</span></div>{selected ? <div className="replay-selection"><strong>{selected.name}{selected.flagged && <em>좌표 불일치</em>}</strong><p>{selected.address}</p><p>{selected.detail}</p><small>위도 {selected.lat.toFixed(6)} / 경도 {selected.lng.toFixed(6)} · 안전/운영 미확인</small></div> : <p className="replay-selection">지도 표식이나 아래 시설명을 선택하면 출처 기준과 확인 사항을 볼 수 있어요.</p>}</section>
      <aside className="replay-card replay-audit"><div className="replay-card-heading"><h2>규칙의 반응</h2><ShieldCheck size={19}/></div><p>{risk.scope}</p><div className="replay-factors">{risk.factors?.map(f => <div key={f.id}><span>{f.label}<small>가중치 {Math.round(f.weight * 100)}%</small></span><strong>{f.available ? `${f.score}점` : '미반영'}</strong></div>)}</div><h3>단계 변화 기록</h3><p className="replay-small">재생 시각까지의 계산 결과. 공식 경보 발령 기록이 아닙니다.</p><ol className="replay-alert-log">{transitions.slice(0, 7).map(r => <li key={r.i}><time>{time(event.frames[r.i].at)}</time><strong>{r.level}</strong><small>{synthetic ? '가상 훈련' : retrospective ? '소급 가정' : '자료 부족'}</small></li>)}</ol>{route && <div className="replay-route-result"><h3>가상 선분 회피 시험</h3><strong>{route.status === 'candidate' ? route.selectedId === 'training-detour' ? '우회 선분 선택' : '직접 선분 선택' : '안내 보류'}</strong><p>지도 선은 실제 도로가 아닙니다. {route.status === 'unverified' ? '통제 정보 결측으로 경로를 표시하지 않습니다.' : '가상 통제 도형과의 교차 여부만 시험합니다.'}</p></div>}</aside>
      <section className="replay-card replay-chart-card"><div className="replay-card-heading"><h2>독봉교 수위 변화</h2><span>선택한 시각까지만 표시 · m</span></div><Timeline frames={event.frames} index={index} threshold={retrospective || synthetic ? bundle.thresholds.alarm : undefined}/><p className="replay-small">{retrospective ? `점선 ${bundle.thresholds.alarm}m는 현재 내부 ‘경계’ 대응값을 소급한 참고선입니다.` : '결측 구간은 선을 연결하지 않습니다.'}</p></section>
      <section className="replay-card replay-facilities"><div className="replay-card-heading"><h2>검토 대상 {facilityList.length}개</h2><input value={search} onChange={e => setSearch(e.target.value)} placeholder="시설명·주소 검색" aria-label="검토 시설 검색"/></div><div className="replay-facility-list">{facilityList.map(f => <button key={f.id} aria-pressed={selected?.id === f.id} onClick={() => onSelect(f)}><span><strong>{f.name}</strong><small>{f.flagged ? '좌표 확인 필요 · 경로 사용 제외' : f.kind === 'shelter' ? '개방·과거 존재 미확인' : '현재 목록 기준 · 위치 검토 필요'}</small></span><span>보기 →</span></button>)}{!facilityList.length && <p>선택한 조건에 해당하는 시설이 없습니다.</p>}</div></section></div>
      </> : <ValidationPanel bundle={bundle}/>}
      <footer className="replay-footer"><strong>검증 범위: 관측 재생·규칙 반응·합성 도형 회피</strong><p>침수 예측 정확도와 실제 회피 경로 안전성은 미검증입니다. 실제 상황에서는 현장 통제와 공식 대피 안내를 우선하세요.</p></footer>
    </main>
  </div>;
}

function Timeline({ frames, index, threshold }: { frames: ReplayFrame[]; index: number; threshold?: number }) {
  const height = 170, bottom = 205, x = (i: number) => 48 + i / Math.max(1, frames.length - 1) * 870;
  // Fixed scale; no future maximum is used to adjust the visible observations.
  const y = (n: number) => bottom - Math.min(5, n) / 5 * height;
  let path = '', pen = false;
  frames.slice(0, index + 1).forEach((f, i) => { if (f.waterLevel === null) { pen = false; return; } path += `${pen ? 'L' : 'M'}${x(i)},${y(f.waterLevel)} `; pen = true; });
  return <svg className="replay-chart" viewBox="0 0 960 245" role="img" aria-label="선택한 재생 시각까지의 수위 그래프, 세로축 0에서 5미터"><title>독봉교 수위 · 결측 구간은 비움</title>{[0, 1, 2, 3, 4, 5].map(n => <g key={n}><path d={`M48 ${y(n)}H918`} stroke="#e2eaf0"/><text x="20" y={y(n) + 4}>{n}</text></g>)}{threshold !== undefined && <path d={`M48 ${y(threshold)}H918`} stroke="#b66526" strokeDasharray="6 6"/>}<path d={path} fill="none" stroke="#227eaf" strokeWidth="2.5"/><path d={`M${x(index)} 30V210`} stroke="#7252b0" strokeDasharray="4 4"/><text x="48" y="234">{time(frames[0].at)}</text><text x="918" y="234" textAnchor="end">{time(frames.at(-1)!.at)}</text>{!path && <text x="480" y="120" textAnchor="middle">수위 결측 · 0m로 대체하지 않음</text>}</svg>;
}

function ValidationPanel({ bundle }: { bundle: ReplayBundle }) {
  const caseTime=Date.parse('2026-08-17T12:00:00+09:00');
  const stress=assessRisk({weather:{ok:true,observedAt:new Date(caseTime).toISOString(),forecastAt:new Date(caseTime+3600000).toISOString(),currentRainfall:124.5,expectedRainfall1h:124.5},river:{ok:false},traffic:{ok:false}},caseTime);
  const geojeCase=RISK_REFERENCES.find(reference=>reference.id==='geoje-2026-case')!;
  return <section className="replay-validation"><div className="replay-card"><p className="replay-kicker">EVIDENCE FIRST</p><h2>작동 확인과 예측 성능은 다릅니다.</h2><p>실제 기록을 재생하고 같은 규칙으로 계산했습니다. 하지만 확인된 침수 시각·범위와 비침수 대조군이 없어 정확도 수치를 만들지 않았습니다.</p><div className="replay-validation-grid"><article><strong>완료</strong><h3>기록·규칙 재현</h3><p>2026년 수위 721개와 강수 자료를 연결. 2024년 수위 결측 보존. 현재 수위 기준 소급 반응을 별도 실험으로 분리.</p></article><article><strong>산출 불가</strong><h3>침수 감지 성능</h3><p>재현율, 오경보율, 경고 선행시간은 미산출. 제보가 없는 곳을 비침수로 간주하지 않음.</p></article><article><strong>합성 시험만</strong><h3>회피 경로 안전성</h3><p>가상 도형 교차·전체 후보 차단·자료 지연 등을 자동 시험. 실제 도로/침수 경계와 시설 개방 검증은 대기.</p></article></div><a className="replay-download-link" href="/data/geoje-validation.v1.json" download>실제 사례 1차 검증 결과 JSON 내려받기 →</a></div><div className="replay-card case-evidence"><div><span>실제 사례 스트레스 시험</span><h2>2026년 거제 집중호우 입력에 위험 방향으로 반응</h2><p>{geojeCase.detail}</p><a href={geojeCase.url} target="_blank" rel="noreferrer">기후에너지환경부 공식 사례 확인 ↗</a></div><div className="case-evidence-metrics"><article><strong>124.5<small>mm/h</small></strong><span>공식 발표 1시간 최대</span></article><article><strong>{stress.level}</strong><span>단일 강수 입력 시 결과</span></article><article><strong>{stress.score}<small>/100</small></strong><span>희석 방지 하한 적용</span></article></div><p className="case-caveat">이 시험은 극단 입력에도 낮은 위험을 내지 않는지 확인한 방향성 회귀시험입니다. 해당 시각·위치의 침수 여부를 맞혔다는 정확도 검증은 아닙니다.</p></div><div className="replay-card"><h2>위험점수 기준과 보완 계획</h2><table><thead><tr><th>현재 내부 정책</th><th>검증 방법</th></tr></thead><tbody><tr><td>강수 35% · 예보 25% · 수위 20% · 통제 20%</td><td>확인된 사례로 강수 단독 기준과 비교. 사건 단위로 학습/시험 분리</td></tr><tr><td>강수 0·10·30·50·80mm/h → 0·20·55·80·100점</td><td>내부 가설값이며 공식 호우특보 기준 아님. 탐지 누락과 오경보를 함께 평가</td></tr><tr><td>강한 강수·위험 수위·통제는 최소 경계 유지</td><td>결측·급상승·지연·전부 차단 사례를 회귀시험. 낮은 위험으로 덮이지 않는지 확인</td></tr><tr><td>현재 기준을 소급하는 옵션</td><td>민감도 실험으로만 보고. 당시 기준·수신 시각이 확보되면 엄격한 as-of 재현으로 교체</td></tr></tbody></table></div><div className="replay-card"><h2>다음 검증에 필요한 원본</h2><ol><li>침수흔적도와 확인된 침수 시작·종료 시각·깊이, 비침수 확인 구간</li><li>지하차도 실제 차로·진입부·통제 시작/해제 이력, 보행/차량 도로망</li><li>관측 수신 시각·예보 발표 시각·당시 기준수위, RF 누적 정의</li><li>과거 시설 존재·개방 이력·접근 가능한 출입구</li></ol><p>2019년 실제 자료를 받을 때도 사건 ID·관측 시각·당시 사용 가능 시각·자료 출처를 보존합니다. 현재는 2019 가상 훈련만 제공하며 날짜만 바꾼 관측자료를 실제 사례로 사용하지 않습니다.</p></div><div className="replay-card"><h2>출처와 기준일</h2>{bundle.sources.map(s => <div className="replay-source" key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title} ↗</a><p>{s.meaning}</p></div>)}</div></section>;
}
