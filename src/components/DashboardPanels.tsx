import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, Clock3, Inbox, ListChecks, Lock, MapPin, RefreshCw, Siren, Unlock } from 'lucide-react';
import type { AIRiskAnalysis, RiskZone } from '../types';
import type { FeedStatus } from '../domain/dataReception';
import { feedStateLabel } from '../domain/dataReception';
import { type CitizenReport, reportStatus } from '../domain/operations';
import type { ReplayBundle, ReplayFrame } from '../domain/replay';
import { displayNumber } from './RiskEvidence';
import { nearestQueryRegion, queryRegions, regionAtReference, regionProvinces, regionDistricts, type NationalQueryRegion } from '../domain/nationalRegions';
import type { AlertFeedView } from '../domain/officialAlertFeed';

// 10-31 관제 웹 개편(①~⑦). 앱에서 뺀 점수·근거·수신 시각을 여기서 보여준다.
const minutesAgo = (at?: string, now = Date.now()) => { const t = at ? Date.parse(at) : NaN; return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60000)) : null; };
const clock = (at?: string) => { const t = at ? Date.parse(at) : NaN; return Number.isFinite(t) ? new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—'; };

/* 전국 관제: 시·도 → 시·군·구 대표 지점(기상청 격자표)으로 조회 위치를 바꾼다. GPS·프리셋 위치는 근처 대표 지점으로 표시. */
export function regionLabelFor(point: { lat: number; lng: number; address?: string }) {
  const exact = regionAtReference(point);
  if (exact) return { label: [exact.province, exact.district].filter(Boolean).join(' '), approximate: false };
  const near = nearestQueryRegion(point, 40);
  return near ? { label: near.label, approximate: true } : { label: point.address?.trim() || '지역 미확인', approximate: true };
}
export function NationalRegionBar({ point, onChoose, disabled }: { point: { lat: number; lng: number }; onChoose: (region: NationalQueryRegion) => void; disabled?: boolean }) {
  const current = regionAtReference(point) ?? nearestQueryRegion(point, 40)?.region;
  const [province, setProvince] = useState(current?.province ?? regionProvinces[0]);
  useEffect(() => { if (current) setProvince(current.province); }, [current?.code]);
  const rows = queryRegions.filter(r => r.province === province), districts = regionDistricts(province);
  const representative = (district: string) => rows.filter(r => r.district === district).find(r => !r.town) ?? rows.find(r => r.district === district);
  return <div className="desk-region-bar" role="group" aria-label="전국 조회 지역">
    <label><span className="desk-sr-only">시·도</span><select aria-label="시·도" value={province} disabled={disabled} onChange={e => setProvince(e.target.value)}>{regionProvinces.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
    <label><span className="desk-sr-only">시·군·구</span><select aria-label="시·군·구" value={current?.province === province ? current.district : ''} disabled={disabled} onChange={e => { const r = e.target.value ? representative(e.target.value) : rows.find(r => !r.district); if (r) onChoose(r); }}><option value="">{current?.province === province && !current.district ? '광역 대표 지점' : '시·군·구 선택'}</option>{districts.map(d => <option key={d} value={d}>{d}</option>)}</select></label>
  </div>;
}

/* ③ 자료 신선도 띠: 기관별 "n분 전 · 상태"를 한 줄로. 지연·미연계를 숨기지 않는다. */
const FEED_NAMES: Record<FeedStatus['id'], string> = { weather: '기상청', river: '홍수통제소', traffic: 'UTIC 도로', shelters: '대피시설', radar: '레이더' };
export function FreshnessBar({ feeds, synthetic, previewOnly=false, now = Date.now(), onOpen, alerts }: { feeds: FeedStatus[]; synthetic: boolean; previewOnly?: boolean; now?: number; onOpen?: () => void; alerts?: AlertFeedView }) {
  // 11-01: 재난문자 칸은 실제 수신 상태(alerts)가 오면 그 값을, 없으면 기존 '미연계'를 보인다.
  const alertAgo = alerts?.fetchedAt ? minutesAgo(alerts.fetchedAt, now) : null;
  const alertValue = !alerts || alerts.phase === 'unlinked' ? '미연계' : ['received', 'partial', 'stale'].includes(alerts.phase) ? (alertAgo === null ? alerts.label : alertAgo < 1 ? '방금' : `${alertAgo}분 전`) : alerts.label;
  const alertNote = alerts && ['received', 'partial'].includes(alerts.phase) ? `${alerts.label} · 지역 ${alerts.count}건` : alerts && alerts.phase === 'stale' ? '오래됨 · 현재 미확인' : '휴대폰 문자 우선';
  return <section className="desk-freshness" aria-label="기관별 자료 신선도">
    <span className="desk-freshness-title"><Clock3 size={14}/>{previewOnly?'로컬 미리보기':synthetic ? '합성 시연 · 실제 자료 미조회' : '자료 신선도'}</span>
    {feeds.map(feed => { const ago = minutesAgo(feed.at, now); return <button key={feed.id} type="button" className={`desk-freshness-item ${feed.state}`} onClick={onOpen} aria-busy={feed.pending}>
      <strong>{FEED_NAMES[feed.id]}</strong>
      <span>{previewOnly?'미조회':synthetic&&feed.state==='waiting'?'시연 중 미조회':feed.state === 'waiting' ? '수신 대기' : ago === null ? '시각 없음' : ago < 1 ? '방금' : `${ago}분 전`}</span>
      <small>{previewOnly?'지도만 연결':synthetic&&feed.state==='waiting'?'실제 API 상태 미검사':feedStateLabel(feed)}</small>
    </button>; })}
    <span className={`desk-freshness-extra ${alerts?.state ?? 'unlinked'}`} data-alert-state={alerts?.state ?? 'unlinked'}><Siren size={14}/><strong>재난문자</strong><span>{alertValue}</span><small>{alertNote}</small></span>
  </section>;
}

/* ② 왜 위험인가: 입력값 → 환산 점수 → 가중합 → 최저점/판단 보류. 기획서 2장 표와 같은 계산. */
export function whyRows(risk: AIRiskAnalysis) {
  const factors = risk.factors ?? [];
  const used = factors.filter(f => f.available && f.score !== null);
  const weightSum = used.reduce((sum, f) => sum + f.weight, 0);
  const weighted = weightSum > 0 ? Math.round(used.reduce((sum, f) => sum + (f.score ?? 0) * f.weight, 0) / weightSum) : null;
  const floorApplied = typeof risk.score === 'number' && weighted !== null && risk.score > weighted + 0.5;
  return { factors, used, weightSum, weighted, floorApplied };
}
export function WhyPanel({ risk, synthetic }: { risk: AIRiskAnalysis; synthetic: boolean }) {
  const { factors, weightSum, weighted, floorApplied } = whyRows(risk);
  const pending = risk.level === '판단 보류' || risk.score === null;
  return <section className="desk-card desk-why" aria-label="위험 판단 근거 계산">
    <div className="desk-card-heading"><div><h2>왜 {risk.level ?? '판단 보류'}인가</h2><p>입력값 → 환산 점수 → 가중합 → 최저점 · 침수 확률이 아닙니다</p></div><ListChecks size={20}/></div>
    <table className="desk-why-table"><thead><tr><th scope="col">요인 · 가중치</th><th scope="col">입력값</th><th scope="col">환산 점수</th><th scope="col">기여</th></tr></thead>
      <tbody>{factors.map(f => <tr key={f.id} className={f.available ? '' : 'desk-why-missing'}>
        <th scope="row">{f.label}<small>{Math.round(f.weight * 100)}%</small></th><td>{f.value}</td>
        <td>{f.available && f.score !== null ? <span className="desk-why-bar"><i style={{ width: `${Math.max(0, Math.min(100, f.score))}%` }}/><b>{Math.round(f.score)}</b></span> : <em>미확인 · 제외</em>}</td>
        <td>{f.available && f.score !== null ? displayNumber(f.score * f.weight, 1) : '—'}</td>
      </tr>)}</tbody>
      <tfoot>
        <tr><th scope="row">가중합</th><td colSpan={2}>{weighted === null ? '계산 불가 · 쓸 수 있는 요인 없음' : `Σ(환산×가중치) ÷ ${Math.round(weightSum * 100)}%`}</td><td><b>{weighted ?? '—'}</b></td></tr>
        <tr className="desk-why-final"><th scope="row">최종</th><td colSpan={2}>{pending ? '판단 보류 · ' + (risk.reason || '현재 강수·도로 자료 누락 또는 자료 충족 60% 미만') : floorApplied ? '최저점 적용 · 강한 강수·위험 수위·통제는 평균에 희석되지 않음' : '가중합 그대로'}{!pending && risk.coverage !== undefined && ` · 자료 충족 ${risk.coverage}%`}</td><td><b>{pending ? '—' : risk.score}</b></td></tr>
      </tfoot></table>
    <p className="desk-why-scale"><span>단계 기준</span><b>85 위험</b><b>65 경계</b><b>30 주의</b><span>미만 낮음</span>{synthetic && <em>합성 시연 입력</em>}</p>
  </section>;
}

/* ④ 8/17 선행 시간: 보존 수위 재생에 앱 판정(기획서 2장 예시)과 공식 문자 시각을 겹친다. */
const LEAD_FROM = '2026-08-16T18:00:00+09:00', LEAD_TO = '2026-08-17T06:00:00+09:00';
export const LEAD_MARKS = [
  { at: '2026-08-17T01:00:00+09:00', label: '앱 위험 판정 91점', kind: 'app' as const, note: '기획서 2장 예시 계산 · 강수 59.2mm·수위 3.16m' },
  { at: '2026-08-17T02:22:00+09:00', label: '공식 재난문자 · 지하차도 통제', kind: 'official' as const, note: '국민안전24 송출 시각' },
];
export function leadMinutes() { return Math.round((Date.parse(LEAD_MARKS[1].at) - Date.parse(LEAD_MARKS[0].at)) / 60000); }
export function LeadSparkline({ frames, thresholds }: { frames: ReplayFrame[]; thresholds?: ReplayBundle['thresholds'] }) {
  const window = frames.filter(f => f.at >= LEAD_FROM && f.at <= LEAD_TO);
  if (!window.length) return <p className="empty-state">보존 수위 자료를 불러오지 못했습니다.</p>;
  const w = 320, h = 96, left = 28, right = 8, top = 10, bottom = 22, t0 = Date.parse(LEAD_FROM), t1 = Date.parse(LEAD_TO);
  const x = (at: string) => left + (Date.parse(at) - t0) / (t1 - t0) * (w - left - right);
  const y = (m: number) => top + (1 - Math.min(5, m) / 5) * (h - top - bottom);
  let d = '', pen = false; window.forEach(f => { if (f.waterLevel === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(f.at).toFixed(1)},${y(f.waterLevel).toFixed(1)} `; pen = true; });
  const tick = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return <svg className="desk-lead-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`8월 16일 18시부터 17일 06시까지 독봉교 수위, 앱 위험 판정 ${tick(LEAD_MARKS[0].at)}, 공식 재난문자 ${tick(LEAD_MARKS[1].at)}`}>
    {[1, 2, 3, 4, 5].map(m => <g key={m}><path d={`M${left} ${y(m)}H${w - right}`} stroke="#e3e9f1"/><text x={left - 4} y={y(m) + 3} textAnchor="end">{m}</text></g>)}
    {thresholds && <path d={`M${left} ${y(thresholds.alarm)}H${w - right}`} stroke="#c0693a" strokeDasharray="3 3"/>}
    <path d={d} fill="none" stroke="#2a7fb6" strokeWidth="2"/>
    {LEAD_MARKS.map(m => <g key={m.kind}><path d={`M${x(m.at)} ${top}V${h - bottom}`} stroke={m.kind === 'app' ? '#b3261e' : '#4b5f78'} strokeDasharray={m.kind === 'app' ? undefined : '3 3'}/><text x={x(m.at) + (m.kind === 'app' ? -3 : 3)} y={top + 8} textAnchor={m.kind === 'app' ? 'end' : 'start'} fill={m.kind === 'app' ? '#b3261e' : '#4b5f78'}>{tick(m.at)}</text></g>)}
    <text x={left} y={h - 6}>{tick(LEAD_FROM)}</text><text x={w - right} y={h - 6} textAnchor="end">{tick(LEAD_TO)}</text>
  </svg>;
}
export function LeadPanel() {
  const [bundle, setBundle] = useState<ReplayBundle | null>(null), [error, setError] = useState('');
  useEffect(() => { const c = new AbortController(); fetch('/data/geoje-replay.v1.json', { signal: c.signal }).then(r => { if (!r.ok) throw new Error('nf'); return r.json(); }).then(setBundle).catch(e => { if (e.name !== 'AbortError') setError('보존 자료 없음'); }); return () => c.abort(); }, []);
  const frames = bundle?.events.find(e => e.id === 'geoje-2026')?.frames ?? [];
  return <section className="desk-card desk-lead" aria-label="2026년 8월 17일 선행 시간">
    <div className="desk-card-heading"><div><h2>8/17 선행 시간 <span className="desk-count">{leadMinutes()}분</span></h2><p>독봉교 관측 수위(m) · 빨간 선 앱 판정 · 점선 공식 문자</p></div></div>
    {error ? <p className="empty-state">{error}</p> : <LeadSparkline frames={frames} thresholds={bundle?.thresholds}/>}
    <ul className="desk-lead-marks">{LEAD_MARKS.map(m => <li key={m.kind} className={m.kind}><i/><strong>{clock(m.at)}</strong><span>{m.label}</span><small>{m.note}</small></li>)}</ul>
    <p className="desk-lead-note">선행 시간은 기획서 2장 예시 계산 기준이며, 침수 예측 정확도 검증이 아닙니다. <a href="/replay">과거 호우 재생 ↗</a></p>
  </section>;
}

/* 우측 타임라인: 수신·경보·제보·다음 할 일을 시간순으로. */
export function EventTimeline({ feeds, hazards, actions, synthetic, now = Date.now() }: { feeds: FeedStatus[]; hazards: RiskZone[]; actions: string[]; synthetic: boolean; now?: number }) {
  const citizen = hazards.filter(z => z.id.startsWith('citizen:'));
  const items = [
    ...feeds.filter(f => f.at).map(f => ({ at: f.at!, icon: <Clock3 size={14}/>, text: `${FEED_NAMES[f.id]} ${f.state === 'received' ? '수신' : feedStateLabel(f)}`, tone: f.state })),
    ...citizen.map(z => ({ at: z.observedAt ?? '', icon: <Inbox size={14}/>, text: `검토된 제보 · ${z.name}`, tone: 'report' })),
    ...hazards.filter(z => !z.id.startsWith('citizen:') && z.observedAt).map(z => ({ at: z.observedAt!, icon: <AlertTriangle size={14}/>, text: `${z.type} · ${z.name}`, tone: 'hazard' })),
  ].filter(i => Number.isFinite(Date.parse(i.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8);
  return <section className="desk-card desk-timeline" aria-label="최근 수신·제보 타임라인">
    <div className="desk-card-heading"><div><h2>타임라인</h2><p>{synthetic ? '합성 시연 시각' : '최근 수신 · 검토된 제보'}</p></div><Clock3 size={20}/></div>
    <ol className="desk-timeline-list">{items.length ? items.map((i, n) => <li key={n} className={`tone-${i.tone}`}><time>{clock(i.at)}</time>{i.icon}<span>{i.text}</span><small>{minutesAgo(i.at, now)}분 전</small></li>) : <li className="empty-state">아직 수신 기록이 없습니다.</li>}</ol>
    <div className="desk-next"><strong>다음 할 일</strong><ul>{actions.length ? actions.slice(0, 3).map(a => <li key={a}>{a}</li>) : <li>공식 재난문자·현장 통제 확인</li>}</ul></div>
  </section>;
}

/* ⑥ 제보 수신함: 운영자 인증값은 메모리에만. 승인은 공개 요약·근거가 있어야 한다. */
type OperatorData = { revision: number; reports: CitizenReport[] };
export function inboxCounts(reports: CitizenReport[], now = Date.now()) {
  const c = { pending: 0, approved: 0, rejected: 0, expired: 0 };
  for (const r of reports) { const s = reportStatus(r, now); if (s === 'expired') c.expired++; else if (s === 'pending') c.pending++; else if (s === 'approved') c.approved++; else c.rejected++; }
  return c;
}
export function InboxPanel({ pendingCount, reviewEnabled, onFocus }: { pendingCount?: number; reviewEnabled?: boolean; onFocus: (p: { lat: number; lng: number }) => void }) {
  const [token, setToken] = useState(''), [data, setData] = useState<OperatorData | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { summary: string; source: string }>>({});
  const request = async (path: string, body?: unknown) => {
    const r = await fetch('/api/operator' + path, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let j: any; try { j = await r.json(); } catch { throw new Error('응답 형식 확인 필요'); }
    if (!r.ok) throw new Error(j.message || '요청 실패'); return j;
  };
  const run = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); setMessage(''); try { await fn(); setData(await request('')); } catch (e) { setMessage(e instanceof Error ? e.message : '실패'); } finally { setBusy(false); } };
  const lock = () => { setToken(''); setData(null); setDrafts({}); setMessage(''); setOpen(false); };
  const counts = useMemo(() => data ? inboxCounts(data.reports) : null, [data]);
  const recent = data ? [...data.reports].sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt)).filter(r => reportStatus(r) !== 'expired').slice(0, 5) : [];
  return <section className="desk-card desk-inbox" aria-label="제보 수신함">
    <div className="desk-card-heading"><div><h2>제보 수신함 {data ? <span className="desk-count">대기 {counts!.pending}</span> : pendingCount !== undefined ? <span className="desk-count">대기 {pendingCount}</span> : null}</h2><p>앱 「위험 제보」 접수분 · 승인한 것만 지도에 표시</p></div><Inbox size={20}/></div>
    {reviewEnabled === false && <p className="desk-inbox-note">이 서버는 운영자 검토가 설정되지 않아 제보를 받지 않습니다.</p>}
    {!data ? <div className="desk-inbox-auth">
      {open ? <><label><span>검토 전용 인증값</span><input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)}/></label><div className="desk-inbox-buttons"><button className="primary-button" disabled={busy || token.length < 32} onClick={() => void run(async () => {})}>{busy ? <RefreshCw size={15} className="animate-spin"/> : <Unlock size={15}/>}열기</button><button className="secondary-button" onClick={lock}>취소</button></div><small>인증값은 이 화면 메모리에만 두고 저장하지 않아요.</small></>
        : <button className="secondary-button" onClick={() => setOpen(true)}><Lock size={15}/>인증하고 수신함 열기</button>}
      {message && <p role="alert" className="inline-warning">{message}</p>}
    </div> : <>
      <div className="desk-inbox-counts"><span className="pending"><b>{counts!.pending}</b>대기</span><span className="approved"><b>{counts!.approved}</b>반영</span><span className="rejected"><b>{counts!.rejected}</b>반려·철회</span><span><b>{counts!.expired}</b>만료</span></div>
      {message && <p role="status" className="inline-warning">{message}</p>}
      <ul className="desk-inbox-list">{recent.length ? recent.map(r => { const s = reportStatus(r), d = drafts[r.id] ?? { summary: r.summary ?? '', source: '' }; const set = (patch: Partial<typeof d>) => setDrafts({ ...drafts, [r.id]: { ...d, ...patch } }); return <li key={r.id} className={`state-${s}`}>
        <div className="desk-inbox-row"><span className="desk-inbox-type">{r.type}</span><strong>{s === 'pending' ? '대기' : s === 'approved' ? '반영됨' : s === 'rejected' ? '반려' : '철회'}</strong><time>{clock(r.receivedAt)} 접수</time><button type="button" className="desk-inbox-map" onClick={() => onFocus({ lat: r.lat, lng: r.lng })} aria-label="지도에서 보기"><MapPin size={15}/></button></div>
        <p>{r.description}</p>
        {s === 'pending' && <div className="desk-inbox-review"><input placeholder="공개 요약(2~100자, 개인정보 금지)" maxLength={100} value={d.summary} onChange={e => set({ summary: e.target.value })}/><input placeholder="검토 근거(5자 이상)" maxLength={250} value={d.source} onChange={e => set({ source: e.target.value })}/><div className="desk-inbox-buttons"><button className="primary-button" disabled={busy || d.summary.trim().length < 2 || d.source.trim().length < 5} onClick={() => void run(async () => { await request('/reports/' + r.id, { state: 'approved', summary: d.summary, source: d.source }); })}><CheckCircle2 size={15}/>반영</button><button className="secondary-button" disabled={busy || d.source.trim().length < 5} onClick={() => void run(async () => { await request('/reports/' + r.id, { state: 'rejected', source: d.source }); })}>반려</button></div></div>}
      </li>; }) : <li className="empty-state">접수된 제보가 없습니다.</li>}</ul>
      <div className="desk-inbox-foot"><a href="/operations">전체 검토 화면 ↗</a><button type="button" className="desk-inbox-lock" onClick={lock}><Lock size={14}/>잠그기</button></div>
    </>}
    <p className="desk-inbox-note"><CircleHelp size={13}/>시민 제보 검토는 기관의 침수 확정이나 공식 통제 발령이 아닙니다.</p>
  </section>;
}
