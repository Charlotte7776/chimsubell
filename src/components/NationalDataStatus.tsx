import React, { useId, useState, lazy, Suspense } from 'react';
import { useAppContext } from '../AppContext';
import { NATIONAL_REGIONS, REGIONAL_STATE_LABELS, regionalDataStatus, type RegionSelection } from '../domain/regionalDataStatus';
import { receiptTime } from './DataReceptionCard';
import type { LiveLoadingSources, LiveSnapshot } from '../types';
import { NATIONAL_BASELINE } from '../data/nationalBaseline';
const NationalExplorer=lazy(()=>import('./NationalExplorer').then(m=>({default:m.NationalExplorer})));

export function NationalDataStatusView({ snapshot, pending, now = Date.now(), offline = false, synthetic = false }: {
  snapshot: LiveSnapshot | null; pending?: LiveLoadingSources; now?: number; offline?: boolean; synthetic?: boolean;
}) {
  const [selection, setSelection] = useState<RegionSelection>('current');
  const titleId = useId(), descriptionId = useId();
  const status = regionalDataStatus(snapshot, { selection, pending, now, offline, synthetic });
  const selectedRegion = selection === 'current' ? status.reference?.id : selection;
  return <section className="national-data-status" aria-labelledby={titleId}>
    <header><h2 id={titleId}>전국 지역별 자료 상태</h2><span>범위 확인 · 위험등급 아님</span></header>
    <p id={descriptionId}>{status.warning}</p>
    <p>위 조회 도구는 2026년 9월 30일 기상청 지역표를 사용합니다. 아래 과거 자료의 지역명과 다를 수 있으며, 다른 기관 코드와 임의로 합치지 않습니다.</p>
    <label className="national-region-picker">확인할 자료 범위
      <select value={selection} aria-describedby={descriptionId} onChange={event => setSelection(event.target.value as RegionSelection)}>
        <option value="current">현재 조회 지점</option>
        {NATIONAL_REGIONS.map(region => <option key={region.id} value={region.id}>{region.name}</option>)}
      </select>
    </label>
    <p className="national-no-probe">이 목록은 표시 범위만 바꿉니다. 지역 일괄 조회·추가 API 호출은 하지 않습니다.</p>
    <aside className="national-baseline" aria-label="확보한 기초자료와 실시간 자료의 구분">
      <h3>확보한 기초·과거 자료 · 실시간 아님</h3>
      <p><a href={NATIONAL_BASELINE.water.sourceUrl} target="_blank" rel="noreferrer">2025 수위관측소 일람표</a>: 전국 {NATIONAL_BASELINE.water.total.toLocaleString()}곳, 원본 주소 기준 17개 시·도.
        {selectedRegion ? <> 선택 범위의 등록 관측소 {NATIONAL_BASELINE.water.regions[selectedRegion]}곳.</> : ' 지역을 선택하면 원본 주소 기준 관측소 수를 확인할 수 있습니다.'}
        {' '}현재 수위·유역 경계·위험점수 적용 완료를 뜻하지 않습니다.</p>
      <p><a href={NATIONAL_BASELINE.roads.sourceUrl} target="_blank" rel="noreferrer">전국 표준노드링크 원본</a> ({NATIONAL_BASELINE.roads.release}): 도로 링크 {NATIONAL_BASELINE.roads.links.toLocaleString()}개.
        {' '}현재 통제와 회전·지하차도 연결 검증은 별개이며, 대용량 원본은 앱에 넣지 않았습니다.</p>
      <p><a href={NATIONAL_BASELINE.weather.sourceUrl} target="_blank" rel="noreferrer">기상청 공개 관측표</a> {NATIONAL_BASELINE.weather.stations}지점의 1회 수집본을 별도 확보했습니다.
        {' '}일강수량 자료로 시간당 강수·예보와 다르며 현재 수신 상태나 위험점수에 섞지 않습니다.</p>
      <p>자료가 확보됐어도 아래 현재 조회 지점의 수신 상태는 독립적으로 확인합니다. 빈 지도는 안전을 뜻하지 않습니다.</p>
    </aside>
    <div className="national-scope" aria-live="polite" aria-atomic="true"><h3>{status.title}</h3><p>{status.scope}</p>{synthetic && <p>합성 시연 · 실제 수신 결과와 분리합니다.</p>}</div>
    <ul className="national-feed-list" aria-label="선택 범위의 자료별 상태">{status.rows.map(row => <li key={row.id}>
      <div className="national-feed-heading"><h4>{row.label}</h4><strong className={`national-feed-state ${row.state}`}>{REGIONAL_STATE_LABELS[row.state]}{row.pending && !['waiting','synthetic','unqueried','unlinked','offline'].includes(row.state) ? ' · 갱신 중' : ''}</strong></div>
      <p>{row.detail}</p>
      {row.state === 'waiting' ? <small>수신 시각 대기</small> : !['unqueried','unlinked','synthetic'].includes(row.state) && <small>{row.id === 'forecast' ? <>발표 {receiptTime(row.at)} · 대상 {receiptTime(row.targetAt)}</> : <>원래 관측·수신 시각 {receiptTime(row.at)}</>}</small>}
    </li>)}</ul>
    <details><summary>전국 확인 범위 17곳 보기</summary><ul className="national-region-list">{NATIONAL_REGIONS.map(region => <li key={region.id}><span>{region.name}</span><span>{!synthetic && status.reference?.id === region.id ? '기준 지점만 조회 · 전역 미검증' : '전역 제공·정확도 미검증'}</span></li>)}</ul></details>
    <p className="national-status-notice">수신 성공 ≠ 침수 정확도 검증 ≠ 통행 안전 보장. 다른 지역의 마지막 수신 값을 이 지역 자료로 재사용하지 않습니다.</p>
  </section>;
}

export function NationalDataStatusCard() {
  const { liveData, liveLoadingSources, trainingStep, demoState } = useAppContext();
  return <><Suspense fallback={<p role="status">전국 조회 도구 불러오는 중…</p>}><NationalExplorer/></Suspense><NationalDataStatusView snapshot={liveData} pending={liveLoadingSources} offline={!navigator.onLine} synthetic={trainingStep !== null || demoState !== '평상시'}/></>;
}
