import React, { useContext, useEffect, useState } from 'react';
import { MessageSquareWarning, Siren } from 'lucide-react';
import { AppContext } from '../AppContext';
import { OFFICIAL_ALERT_NOTICE } from '../domain/riskCommunication';
import { queryRegion, regionAtReference } from '../domain/nationalRegions';
import { ALERT_FEED_POLL_MS, alertFeedView, alertFloodInfo, alertRegionFor, alertTimeLabel, parseAlertFeed, type AlertFeedResponse, type AlertFeedView } from '../domain/officialAlertFeed';

/* 11-01 공식 재난문자 수신 상태 공유 저장소. 화면의 여러 조각(홈 접이식 줄, 관제 패널, 신선도 띠, 데이터 현황)이
   같은 지역코드를 구독하면 한 번만 60초 간격으로 /api/alerts 를 조회한다. 합성 시연·오프라인이면 조회하지 않는다. */
type Entry = { result: AlertFeedResponse | null; failed: boolean; loading: boolean; subscribers: Set<() => void>; timer?: ReturnType<typeof setInterval>; controller?: AbortController };
const entries = new Map<string, Entry>();
const notify = (entry: Entry) => entry.subscribers.forEach(fn => fn());
async function load(code: string) {
  const entry = entries.get(code); if (!entry) return;
  entry.controller?.abort(); const controller = new AbortController(); entry.controller = controller; entry.loading = true; notify(entry);
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const r = await fetch('/api/alerts?code=' + encodeURIComponent(code), { signal: controller.signal });
    if (!r.ok) throw Error('HTTP_' + r.status);
    const value = parseAlertFeed(await r.json(), code);
    if (entries.get(code) === entry && !controller.signal.aborted) { entry.result = value; entry.failed = false; }
  } catch { if (entries.get(code) === entry && !controller.signal.aborted) entry.failed = true; }
  finally { clearTimeout(timeout); if (entries.get(code) === entry && entry.controller === controller) { entry.loading = false; notify(entry); } }
}
function subscribe(code: string, fn: () => void) {
  let entry = entries.get(code);
  if (!entry) { entry = { result: null, failed: false, loading: false, subscribers: new Set() }; entries.set(code, entry); }
  entry.subscribers.add(fn);
  if (entry.subscribers.size === 1) { void load(code); entry.timer = setInterval(() => void load(code), ALERT_FEED_POLL_MS); }
  return () => {
    const current = entries.get(code); if (!current) return;
    current.subscribers.delete(fn);
    if (!current.subscribers.size) { if (current.timer) clearInterval(current.timer); current.controller?.abort(); entries.delete(code); }
  };
}
export function refreshOfficialAlerts(code: string) { if (entries.has(code)) void load(code); }

function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  return online;
}
/* 11-24 GPS 좌표 → 실제 행정경계 시·군·구(서버 /api/region-at, 카카오). 대표 지점과 정확히 같은 좌표면 묻지 않는다.
   실패하면 기존처럼 가까운 대표 지점을 쓴다.
   11-24 검토 반영: ① 답을 기다리는 동안 '근처 대표 지점'으로 먼저 조회했다가 바꾸면 그 사이 재난문자 판단이 비어 단계가 잠깐 내려가고
   다시 '위험'이 되며 진동 알림이 또 울렸다 → 기다리는 동안은 '조회 중'(바꾸지 않음). ② 답이 오면 이 값을 쓰는 모든 화면 조각에 알린다. */
const adminCache = new Map<string, string>(); // 값: 지역코드 | 'none'(실패·모름 → 근처 대표 지점) | 'pending'
const adminListeners = new Set<() => void>();
const adminSettle = (key: string, value: string) => { adminCache.set(key, value); adminListeners.forEach(fn => fn()); };
function useAdminRegion(point: { lat: number; lng: number } | undefined, skip: boolean): { region?: ReturnType<typeof queryRegion>; pending: boolean } {
  const key = point && !skip && !regionAtReference(point) ? `${point.lat.toFixed(3)},${point.lng.toFixed(3)}` : '';
  const [, bump] = useState(0);
  useEffect(() => { const fn = () => bump(n => n + 1); adminListeners.add(fn); return () => { adminListeners.delete(fn); }; }, []);
  useEffect(() => {
    if (!key || adminCache.has(key)) return;
    adminSettle(key, 'pending');
    const [lat, lng] = key.split(',');
    fetch(`/api/region-at?lat=${lat}&lng=${lng}`, { signal: AbortSignal.timeout(10_000) }).then(r => r.ok ? r.json() : null).then(v => {
      adminSettle(key, v && typeof v.code === 'string' && queryRegion(v.code) ? v.code : 'none');
    }).catch(() => adminSettle(key, 'none'));
  }, [key]);
  const value = key ? adminCache.get(key) : undefined;
  if (!key) return { pending: false };
  if (value === undefined || value === 'pending') return { pending: true };
  return { region: value === 'none' ? undefined : queryRegion(value), pending: false };
}
/* AppProvider 밖(정적 렌더·시험)에서는 기존 '미연계' 고정 문구를 그대로 돌려준다. */
export function useOfficialAlertFeed(): AlertFeedView {
  const context = useContext(AppContext);
  const synthetic = !!context && (context.trainingStep !== null || context.demoState !== '평상시');
  const admin = useAdminRegion(context?.mockData.userLocation, !context || synthetic);
  const region = context && !synthetic && !admin.pending ? admin.region ?? alertRegionFor(context.mockData.userLocation) : undefined;
  const code = region?.code;
  const online = useOnline();
  const [, bump] = useState(0);
  useEffect(() => { if (!code || !online) return; return subscribe(code, () => bump(n => n + 1)); }, [code, online]);
  if (!context) return alertFeedView({ result: null });
  const entry = code ? entries.get(code) : undefined;
  return alertFeedView({ result: entry?.result?.alerts ?? null, regionName: region ? [region.province, region.district].filter(Boolean).join(' ') : undefined, loading: (admin.pending && !synthetic) || (!!code && !entry?.result && (!entry || entry.loading)), failed: !!entry?.failed, synthetic, offline: !online });
}

export function OfficialAlertItems({ view, limit = view.items.length, now = Date.now(), className = 'official-alert-items' }: { view: AlertFeedView; limit?: number; now?: number; className?: string }) {
  if (!view.items.length) return null;
  return <ul className={className}>{view.items.slice(0, limit).map(m => <li key={m.id}>
    <div className="official-alert-meta"><time dateTime={m.issuedAt}>{alertTimeLabel(m.issuedAt, now)}</time>{m.step && <span className="official-alert-step">{m.step}</span>}{(() => { const f = alertFloodInfo(m); const label = f.tag === 'release' ? '호우·홍수 해제' : f.tag === 'flood' ? (f.by === 'ai' ? '침수 관련 · AI 판단' : '침수 관련') : (f.by === 'ai' ? (f.aiDisagree ? '침수 무관 · AI 판단(규칙은 관련)' : '침수 무관 · AI 판단') : '침수 무관 · 참고');
      return <span className={'official-alert-flood ' + f.tag + (f.by === 'ai' || f.aiDisagree ? ' ai' : '')} title={f.aiReason ? 'AI 근거: ' + f.aiReason : '규칙(문자 종류·핵심어) 판단'}>{label}</span>; })()}<span className="official-alert-regions">{m.regions.slice(0, 2).join(', ')}{m.regions.length > 2 ? ` 외 ${m.regions.length - 2}` : ''}</span></div>
    {/* 11-23 쉬운 말 한 줄(AI, 검사 통과분만) — 원문은 바로 아래 그대로 */}
    {m.easy && <p className="alert-easy-line"><span className="alert-places-label">쉬운 말 · AI</span> {m.easy.ko}{m.easy.en && <small lang="en"> · {m.easy.en}</small>}</p>}
    <p>{m.text}</p>
    {!!m.places?.length && <div className="alert-places" aria-label="AI 해석 장소(참고)"><span className="alert-places-label">AI 해석 · 참고</span>{m.places.map(p => <span key={p.name} className={'alert-place-chip action-' + (p.action === '대피' ? 'evac' : p.action === '범람·침수' ? 'flood' : p.action === '통제·금지' ? 'block' : 'note')} title={'원문: ' + p.quote + (p.matched ? ' · 지도 검색: ' + p.matched : '')}>{p.name} · {p.action}{p.lat === undefined ? ' · 위치 미확인' : ''}</span>)}</div>}
  </li>)}</ul>;
}

/* 관제 상황판 오른쪽 열 카드. */
export function OfficialAlertPanel({ view, now = Date.now() }: { view: AlertFeedView; now?: number }) {
  return <section className={`desk-card desk-alerts phase-${view.phase}`} aria-label="공식 재난문자" data-alert-state={view.state}>
    <div className="desk-card-heading"><div><h2>공식 재난문자 <span className={`desk-alert-state ${view.state}`}>{view.label}</span></h2><p>{view.regionName ? `${view.regionName} · 행정안전부 긴급재난문자(최근 24시간)` : '행정안전부 긴급재난문자'}</p></div><Siren size={20}/></div>
    <p className="desk-alert-title">{view.title}</p>
    <OfficialAlertItems view={view} now={now} className="desk-alert-list"/>
    <p className="desk-alert-detail">{view.detail}</p>
    {view.fetchedAt && <p className="desk-alert-foot">수신 {alertTimeLabel(view.fetchedAt, now)}{view.totalCount !== undefined ? ` · 전국 최근 문자 ${view.totalCount}건 중 지역 일치 ${view.count}건` : ''}</p>}
    <p className="desk-alert-priority"><MessageSquareWarning size={14}/>{view.priority} {OFFICIAL_ALERT_NOTICE.scoreScope}</p>
  </section>;
}
