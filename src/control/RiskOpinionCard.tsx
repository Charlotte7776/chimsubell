import React, { useEffect, useState } from 'react';
import { Scale, RefreshCw, CloudRain, Waves, MessageSquareWarning, Users, Cctv, MapPinned, Eye, ListChecks, Bot } from 'lucide-react';
import type { SituationFacts } from '../domain/situationBrief';
import { compareOpinion, opinionBadge, opinionVerdict, signalChips, type OpinionSignal, type OpinionStatus, type RiskOpinion } from '../domain/riskOpinion';
import { LevelRaisePanel } from './LevelRaisePanel';
import { TrafficLight } from '../components/TrafficLight';
import type { AIRiskAnalysis } from '../types';
const tl = (level: string) => (['낮음', '주의', '경계', '위험'].includes(level) ? level : '판단 보류') as AIRiskAnalysis['level'];
// 12-07 관제 "AI 의견": 규칙 단계는 먼저 그대로 보이고, 2~4초 뒤 AI가 따로 본 단계가 붙는다.
// AI는 규칙 단계·점수를 모른 채 판단한다. 다르면 '확인 필요'. 공식 단계는 바뀌지 않는다. 실패하면 규칙 판단만.
// 12-07 사용자: 글이 많다 → 단계 모양(● △ ◆ ⬣) + 기호(= ! ↓) + 신호 아이콘 칩으로 한눈에. 자세한 근거는 접어 둔다.
const SIGNAL_ICON: Record<OpinionSignal, { icon: React.ReactNode; name: string }> = {
  rain: { icon: <CloudRain size={16} />, name: '비' }, river: { icon: <Waves size={16} />, name: '하천' },
  alert: { icon: <MessageSquareWarning size={16} />, name: '재난문자' }, report: { icon: <Users size={16} />, name: '제보' },
  cctv: { icon: <Cctv size={16} />, name: 'CCTV' }, floodzone: { icon: <MapPinned size={16} />, name: '침수 예상 구역' },
};
/** "지금 할 일"에서 누르면 AI 의견 카드로 옮겨 가 테두리를 잠깐 강조한다. */
export function focusOpinionCard() {
  const el = document.querySelector<HTMLElement>('.risk-opinion'); if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('risk-opinion-focus');
  window.setTimeout(() => el.classList.remove('risk-opinion-focus'), 1800);
}
type State ={ busy: boolean; opinion: RiskOpinion | null; ms?: number; cached?: boolean; reason?: string };
export function RiskOpinionCard({ facts, point, onStatus }: { facts: SituationFacts; point?: { lat: number; lng: number }; onStatus?: (s: OpinionStatus | null) => void }) {
  const key = JSON.stringify(facts);
  const [state, setState] = useState<State>({ busy: true, opinion: null }), [again, setAgain] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setState({ busy: true, opinion: null });
    const timer = window.setTimeout(() => {
      fetch('/api/risk-opinion', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, credentials: 'same-origin', signal: controller.signal, body: JSON.stringify({ facts: JSON.parse(key) }) })
        .then(r => (r.ok ? r.json() : null))
        .then(v => { if (!controller.signal.aborted) setState({ busy: false, opinion: v?.opinion ? { ...v.opinion, signals: v.opinion.signals ?? [] } : null, ms: v?.ms, cached: v?.cached, reason: v?.opinion ? undefined : v?.reason ?? 'AI 의견을 받지 못했습니다.' }); })
        .catch(() => { if (!controller.signal.aborted) setState({ busy: false, opinion: null, reason: 'AI 의견을 받지 못했습니다.' }); });
    }, 900);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, again]);
  const rule = facts.level, o = state.opinion;
  const match = o ? compareOpinion(rule, o.level) : 'unknown';
  const badge = o ? opinionBadge(match, o.level) : null;
  const chips = o ? signalChips(facts, o.signals) : [];
  // 12-07 사용자: AI가 확인 필요면 관제 "지금 할 일" 맨 위에도 한 줄. 담당자가 올려 두었으면 그 단계를 보여 준다.
  const [override, setOverride] = useState<OpinionStatus['override']>(null);
  const tone = badge?.tone ?? 'none', aiLevel = o?.level;
  useEffect(() => { onStatus?.(state.busy && !override ? null : { tone, rule, ai: aiLevel, override }); }, [tone, rule, aiLevel, override?.level, override?.expiresAt, state.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onStatus?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <section className={`desk-card risk-opinion${badge ? ` risk-opinion-${badge.tone}` : ''}`} aria-live="polite">
    <header><h2><Scale size={18} />AI 의견</h2>
      <button type="button" onClick={() => setAgain(n => n + 1)} disabled={state.busy} aria-label="AI 의견 다시 받기"><RefreshCw size={14} className={state.busy ? 'animate-spin' : ''} /></button></header>
    {/* 화면 읽기 프로그램용 한 문장(아래 기호·모양은 aria-hidden) */}
    <p className="sr-only">{o ? opinionVerdict(match, rule, o.level).text : state.busy ? 'AI가 따로 판단하는 중' : `AI 의견 없음, 공식 단계 ${rule}`}</p>
    <div className="risk-opinion-vs" aria-hidden="true">
      {/* 12-07 사용자: 시민 앱 신호등과 똑같이(낮음 초록·주의/경계 노랑·위험 빨강·판단 보류 모두 꺼짐) + 단계 글자 */}
      <div className="risk-opinion-tile" data-level={rule}><span className="risk-opinion-who"><ListChecks size={14} />규칙</span><TrafficLight level={tl(rule)} /><strong>{rule}</strong></div>
      <div className={`risk-opinion-mark ${badge?.tone ?? (state.busy ? 'busy' : 'none')}`}>{state.busy ? '…' : badge?.mark ?? '–'}<small>{state.busy ? '판단 중' : badge?.text ?? 'AI 없음'}</small></div>
      <div className="risk-opinion-tile" data-level={o?.level}><span className="risk-opinion-who"><Bot size={14} />AI</span>{o ? <><TrafficLight level={o.level} /><strong>{o.level}</strong></> : <><TrafficLight level="판단 보류" /><strong className="risk-opinion-empty">{state.busy ? '판단 중' : '없음'}</strong></>}</div>
    </div>
    {chips.length > 0 && <ul className="risk-opinion-chips" aria-label="AI가 본 신호">{chips.map(c => <li key={c.key} title={SIGNAL_ICON[c.key].name}>{SIGNAL_ICON[c.key].icon}<span className="sr-only">{SIGNAL_ICON[c.key].name}</span>{c.label}</li>)}</ul>}
    {o && <p className="risk-opinion-watch"><Eye size={16} aria-label="지켜볼 것" />{o.watch}</p>}
    {o && <details className="risk-opinion-more"><summary>근거 {o.reasons.length}</summary><ul>{o.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></details>}
    {!state.busy && !o && <p className="risk-opinion-note">{state.reason}</p>}
    {/* 12-07 담당자 단계 올리기(올리기만·3시간). AI가 더 높게 보면 강조. */}
    <LevelRaisePanel ruleLevel={rule} aiLevel={o?.level} point={point} region={facts.region} synthetic={facts.synthetic} emphasize={badge?.tone === 'check'} onActive={setOverride} />
    <small className="risk-opinion-foot">참고 의견 · 확정은 담당자{o && !state.cached && state.ms ? ` · ${(state.ms / 1000).toFixed(1)}초` : ''}</small>
  </section>;
}
