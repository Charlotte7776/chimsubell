import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, Clock3, Lock, RotateCw, X } from 'lucide-react';
import { TrafficLight } from '../components/TrafficLight';
import { durationLabel, isActiveOverride, OVERRIDE_DURATION, raiseChoices, validDuration, type LevelOverrideRecord, type RaiseLevel } from '../domain/levelOverride';
// 12-07 사용자: AI가 '위험'인데 규칙이 '판단 보류'면 관리자가 단계를 조정할 수 있게.
// 결정: 관제+시민 앱, 올리기만. 로그인한 담당자만(운영자 키). 유지 시간은 담당자가 정함(기본 3시간, 30분~24시간),
// 시간이 지나면 저절로 끝나고 다시 확인하면 고른 시간만큼 새로 셈. 누가·언제·왜 남김.
// 12-07 사용자: 버튼도 시민 앱 신호등과 똑같이(신호등 + 단계 글자).
// 시연(합성) 화면에서는 서버에 저장하지 않고 이 화면에서만 보여 준다.
const TOKEN_KEY = 'rainpath.operatorToken.session', ACTOR_KEY = 'rainpath.operatorName.session';
const read = (k: string) => { try { return sessionStorage.getItem(k) ?? ''; } catch { return ''; } };
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
type Props = { ruleLevel: string; aiLevel?: string; point?: { lat: number; lng: number }; region: string; synthetic: boolean; emphasize: boolean;
  /** 12-07 지금 올려 둔 단계를 바깥(관제 "지금 할 일")에 알린다. */ onActive?: (o: { level: string; expiresAt: string } | null) => void };

/** 유지 시간 고르기: 자주 쓰는 시간 버튼 + 직접 입력(시간·분). */
function DurationPicker({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const preset = (OVERRIDE_DURATION.presetsMin as readonly number[]).includes(value);
  const [custom, setCustom] = useState(!preset);
  const h = Math.floor(value / 60), m = value % 60;
  return <div className="level-raise-duration" role="group" aria-label="유지 시간">
    <span className="level-raise-field"><Clock3 size={14} aria-hidden="true" />유지</span>
    {OVERRIDE_DURATION.presetsMin.map(p => <button type="button" key={p} className={!custom && value === p ? 'picked' : ''} aria-pressed={!custom && value === p} onClick={() => { setCustom(false); onChange(p); }}>{durationLabel(p)}</button>)}
    <button type="button" className={custom ? 'picked' : ''} aria-pressed={custom} onClick={() => setCustom(true)}>직접</button>
    {custom && <span className="level-raise-custom">
      <input type="number" inputMode="numeric" min={0} max={24} value={h} aria-label="시간" onChange={e => { const nh = Math.max(0, Math.min(24, Math.floor(Number(e.target.value) || 0))); onChange(nh * 60 + (nh >= 24 ? 0 : m)); }} />시간
      <input type="number" inputMode="numeric" min={0} max={59} step={1} value={m} aria-label="분" disabled={h >= 24} onChange={e => onChange(h * 60 + Math.max(0, Math.min(59, Math.floor(Number(e.target.value) || 0))))} />분
    </span>}
  </div>;
}

export function LevelRaisePanel({ ruleLevel, aiLevel, point, region, synthetic, emphasize, onActive }: Props) {
  const token = read(TOKEN_KEY), operator = token.length >= 32, canWrite = operator || synthetic;
  const [current, setCurrent] = useState<LevelOverrideRecord | null>(null);
  const [pick, setPick] = useState<RaiseLevel | null>(null), [reason, setReason] = useState(''), [actor, setActor] = useState(() => read(ACTOR_KEY));
  const [duration, setDuration] = useState<number>(OVERRIDE_DURATION.defaultMin);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const where = point ? `${point.lat.toFixed(3)},${point.lng.toFixed(3)}` : '';
  // 12-07 Codex 점검: 저장·해제 중 다른 지역으로 옮기면 늦게 온 응답이 새 지역 패널에 붙었다 → 요청 때 지역과 같을 때만 반영.
  // 12-07 Codex 재점검: A→B→A로 돌아오면 A의 옛 응답도 통과했다 → 지역이 바뀔 때마다 세대 번호를 올려 비교. 새 지역에서는 버튼도 바로 풀린다.
  const epoch = useRef(0);
  const [askName, setAskName] = useState(false);
  useEffect(() => {
    epoch.current++; setBusy(false);
    setCurrent(null); setPick(null); setMessage(''); setAskName(false);
    if (!operator || synthetic || !point) return;
    const controller = new AbortController();
    fetch('/api/operator/level-override?' + new URLSearchParams({ lat: String(point.lat), lng: String(point.lng) }), { headers: { Authorization: 'Bearer ' + token }, credentials: 'same-origin', signal: controller.signal })
      .then(r => (r.ok ? r.json() : null)).then(v => { if (!controller.signal.aborted && v?.item) setCurrent(v.item); }).catch(() => {});
    return () => controller.abort();
  }, [where, operator, synthetic]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = isActiveOverride(current) ? current : null;
  const choices = raiseChoices(active ? active.level : ruleLevel);
  useEffect(() => { onActive?.(active ? { level: active.level, expiresAt: active.expiresAt } : null); }, [active?.level, active?.expiresAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = async (path: string, body: object) => {
    const r = await fetch(path, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, credentials: 'same-origin', body: JSON.stringify(body) });
    const v = await r.json().catch(() => null);
    if (!r.ok || !v?.ok) throw new Error(v?.message ?? '저장하지 못했습니다.');
    return v.item as LevelOverrideRecord;
  };
  const open = (level: RaiseLevel, why: string, minutes: number) => { setPick(level); setReason(why); setDuration(minutes); setMessage(''); };
  const save = async () => {
    if (!pick) return;
    if (actor.trim().length < 2 || reason.trim().length < 2) { setMessage('이름과 사유를 2자 이상 적어 주세요.'); return; }
    if (!validDuration(duration)) { setMessage('유지 시간은 30분~24시간으로 정해 주세요.'); return; }
    try { sessionStorage.setItem(ACTOR_KEY, actor.trim()); } catch { /* 저장 불가 */ }
    setBusy(true); setMessage('');
    const body = { level: pick, ruleLevel, aiLevel, actor: actor.trim(), reason: reason.trim(), durationMin: duration };
    const asked = epoch.current;
    try {
      if (synthetic || !point) {
        const now = Date.now(), at = new Date(now).toISOString();
        setCurrent({ id: 'override:demo', lat: point?.lat ?? 0, lng: point?.lng ?? 0, radius: 3000, region, ...body, confirmedAt: at, expiresAt: new Date(now + duration * 60000).toISOString(),
          history: [...(active?.history ?? []), { at, actor: body.actor, action: active ? 'reconfirm' : 'raise', level: pick, reason: body.reason, durationMin: duration }] });
      } else {
        // 지금 걸린 기록을 다시 확인·더 올리면 그 기록 id·확인 시각을 함께 보낸다(원래 중심 유지, 그 사이 바뀌었으면 서버가 거절).
        const saved = await post('/api/operator/level-override', { lat: point.lat, lng: point.lng, region, ...body, ...(active ? { id: active.id, confirmedAt: active.confirmedAt } : {}) });
        if (epoch.current !== asked) return;
        setCurrent(saved);
      }
      setPick(null);
    } catch (e) { if (epoch.current === asked) setMessage(e instanceof Error ? e.message : '저장하지 못했습니다.'); } finally { if (epoch.current === asked) setBusy(false); }
  };
  const release = async () => {
    if (!active) return;
    // 12-07 Codex 점검: 이름 칸이 비면 처음 올린 사람 이름으로 해제 기록이 남았다 → 해제하는 사람 이름을 받는다.
    if (!synthetic && actor.trim().length < 2) { setAskName(true); setMessage('해제하는 담당자 이름을 적어 주세요.'); return; }
    try { sessionStorage.setItem(ACTOR_KEY, actor.trim()); } catch { /* 저장 불가 */ }
    const asked = epoch.current; setBusy(true); setMessage('');
    try {
      if (synthetic || active.id === 'override:demo') setCurrent(null);
      else { const released = await post(`/api/operator/level-override/${active.id}/release`, { actor: actor.trim(), confirmedAt: active.confirmedAt }); if (epoch.current !== asked) return; setCurrent(released); }
      setPick(null); setAskName(false);
    }
    catch (e) { if (epoch.current === asked) setMessage(e instanceof Error ? e.message : '해제하지 못했습니다.'); } finally { if (epoch.current === asked) setBusy(false); }
  };
  const levelButton = (l: RaiseLevel, onClick: () => void, extra = '') =>
    <button type="button" key={l} data-level={l} className={`level-raise-light${pick === l ? ' picked' : ''}${extra}`} aria-pressed={pick === l} onClick={onClick}><TrafficLight level={l} size="sm" /><b>{l}</b></button>;

  // 규칙이 이미 '위험'처럼 더 올릴 단계가 없고 올려 둔 것도 없으면 아무것도 보이지 않는다.
  if (!active && choices.length === 0) return null;
  if (!canWrite) return emphasize ? <p className="level-raise-locked"><Lock size={14} aria-hidden="true" />단계 올리기는 담당자 로그인 후</p> : null;
  const suggest = (aiLevel ? `AI '${aiLevel}' · 규칙 '${ruleLevel}' · 담당자 확인` : `규칙 '${ruleLevel}' · 담당자 확인`);
  return <div className={`level-raise${active ? ' on' : ''}`} data-level={active?.level}>
    {active ? <div className="level-raise-active" role="status">
      <span className="level-raise-badge"><TrafficLight level={active.level} size="sm" /><strong>담당자 확인: {active.level}</strong></span>
      <span className="level-raise-meta">{hhmm(active.expiresAt)}까지({durationLabel(active.durationMin ?? OVERRIDE_DURATION.defaultMin)}) · {active.actor} · {active.reason}</span>
      <span className="level-raise-actions">
        <button type="button" disabled={busy} onClick={() => open(active.level, active.reason, active.durationMin ?? OVERRIDE_DURATION.defaultMin)} aria-label="다시 확인해 유지 시간 새로 정하기"><RotateCw size={14} aria-hidden="true" />다시 확인</button>
        <button type="button" disabled={busy} onClick={() => void release()} aria-label="담당자 단계 해제(규칙 단계로 돌아감)"><X size={14} aria-hidden="true" />해제</button>
      </span>
    </div> : choices.length > 0 && <div className={`level-raise-row${emphasize ? ' emphasize' : ''}`}>
      <span className="level-raise-label"><ArrowUpCircle size={16} aria-hidden="true" />단계 올리기</span>
      {choices.map(l => levelButton(l, () => open(l, reason || suggest, duration), l === aiLevel ? ' suggest' : ''))}
    </div>}
    {active && choices.length > 0 && <div className="level-raise-row"><span className="level-raise-label">더 올리기</span>{choices.map(l => levelButton(l, () => open(l, active.reason, duration)))}</div>}
    {pick && <form className="level-raise-form" onSubmit={e => { e.preventDefault(); void save(); }}>
      <DurationPicker value={duration} onChange={setDuration} />
      <label><span className="level-raise-field">이름</span><input value={actor} onChange={e => setActor(e.target.value)} maxLength={20} placeholder="담당자" autoComplete="off" /></label>
      <label><span className="level-raise-field">사유</span><input value={reason} onChange={e => setReason(e.target.value)} maxLength={60} /></label>
      <span className="level-raise-actions"><button type="submit" className="primary" data-level={pick} disabled={busy}><TrafficLight level={pick} size="sm" />{pick} · {validDuration(duration) ? durationLabel(duration) : '시간 확인'}</button><button type="button" onClick={() => setPick(null)}>취소</button></span>
    </form>}
    {askName && active && <form className="level-raise-form" onSubmit={e => { e.preventDefault(); void release(); }}>
      <label><span className="level-raise-field">이름</span><input value={actor} onChange={e => setActor(e.target.value)} maxLength={20} placeholder="해제하는 담당자" autoComplete="off" autoFocus /></label>
      <span className="level-raise-actions"><button type="submit" disabled={busy}><X size={14} aria-hidden="true" />해제</button><button type="button" onClick={() => { setAskName(false); setMessage(''); }}>취소</button></span>
    </form>}
    {message && <p className="level-raise-msg" role="alert">{message}</p>}
    <small className="level-raise-foot">올리기만 · 정한 시간 뒤 자동 해제(30분~24시간) · 시민 앱에 "담당자 확인" 표시{synthetic ? ' · 시연: 저장 안 함' : ''}</small>
  </div>;
}
