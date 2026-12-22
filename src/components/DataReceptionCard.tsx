import React from 'react';
import { Database, CheckCircle2, Clock3, CircleHelp, RefreshCw } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { dataReception, feedStateLabel, type FeedStatus } from '../domain/dataReception';
import { observationTime } from '../domain/risk';
import { OFFICIAL_ALERT_NOTICE } from '../domain/riskCommunication';
import type { AlertFeedView } from '../domain/officialAlertFeed';
import { useOfficialAlertFeed } from './OfficialAlertFeed';

export function receiptTime(value?: string) {
  const time = observationTime(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' }) : '시각 미확인';
}
export function DataReceptionView({ feeds, coverage, synthetic = false, expanded = false, loading = false, alerts }: {
  feeds: FeedStatus[]; coverage: number; synthetic?: boolean; expanded?: boolean; loading?: boolean; alerts?: AlertFeedView;
}) {
  // 11-01: 재난문자 줄은 실제 수신 상태가 있으면 그 제목을, 없으면 기존 '미연계'를 보인다. 기관 수신 수(n/5)에는 넣지 않는다.
  const alertTitle = alerts && alerts.phase !== 'unlinked' ? alerts.title : OFFICIAL_ALERT_NOTICE.title;
  const received = feeds.filter(feed => feed.state === 'received').length;
  const waiting = loading && feeds.every(feed => feed.state === 'waiting');
  const pendingCount = feeds.filter(feed => feed.pending).length;
  const label = (feed: FeedStatus) => waiting && feed.state === 'waiting' ? '조회 중' : feedStateLabel(feed);
  return <section className="data-reception-card" aria-label="공공데이터 수신 상태">
    <div className="reception-heading"><h2><Database size={18}/>데이터 수신 상태</h2><span>{synthetic ? '합성 시연' : waiting ? '기관 자료 확인 중' : `${received}/${feeds.length} 수신`}</span></div>
    {synthetic ? <p className="reception-copy">아래 위험지수·시설·경로는 합성 시연입니다. 실제 API의 수신 상태와 혼합하지 않습니다.</p> : <>
      {waiting && <p className="reception-loading" role="status"><RefreshCw size={15} className="animate-spin"/>기관 응답을 기다리고 있습니다. 아직 수신 완료가 아닙니다.</p>}
      {!waiting && pendingCount > 0 && <p className="reception-loading" role="status"><RefreshCw size={15} className="animate-spin"/>{pendingCount}개 자료 조회·갱신 중 · 도착한 자료부터 표시합니다. 기존 값은 원래 관측시각을 유지합니다.</p>}
      <div className="reception-chips">{feeds.filter(feed => feed.id !== 'radar').map(feed => <span key={feed.id} className={`feed-chip ${feed.state}`}><i/>{feed.label.replace('기상청 ', '').replace('홍수통제소 ', '').replace('행정안전부 ', '')}<strong>{label(feed)}</strong></span>)}</div>
      <p className="reception-alert-scope" data-alert-state={alerts?.state ?? 'unlinked'}><strong>{alertTitle}</strong> · 위 기관 수신 수와 별개입니다.</p>
      <p className="reception-copy">판단에 사용 가능한 가중치 <strong>{coverage}%</strong> · API 수신 건수와 다른 지표입니다.</p>
      <details open={expanded || undefined}><summary>수신 시각·미수신 영향 자세히</summary>
        <div className="reception-list">{feeds.map(feed => <article key={feed.id} className={`reception-item ${feed.state}`}>
          {feed.state === 'received' ? <CheckCircle2 size={17}/> : feed.state === 'stale' || feed.state === 'retained' ? <Clock3 size={17}/> : <CircleHelp size={17}/>}
          <div><div className="reception-item-title"><strong>{feed.label}</strong><span>{label(feed)}</span></div><small>{feed.state==='waiting'?'수신 시각 대기':receiptTime(feed.at)}</small><p>{waiting || feed.state==='waiting' ? '수신 시각과 값은 이 기관의 응답이 도착한 뒤 표시합니다.' : feed.detail}</p></div>
        </article>)}</div>
      </details>
    </>}
  </section>;
}
export function DataReceptionCard({ expanded = false }: { expanded?: boolean }) {
  const { liveData, mockData, demoState, trainingStep, isLiveLoading, liveLoadingSources } = useAppContext();
  const alerts = useOfficialAlertFeed();
  return <DataReceptionView feeds={dataReception(liveData, Date.now(), !navigator.onLine, liveLoadingSources)} coverage={mockData.aiAnalysis.coverage ?? 0}
    synthetic={trainingStep !== null || demoState !== '평상시'} expanded={expanded} loading={isLiveLoading} alerts={alerts}/>;
}
