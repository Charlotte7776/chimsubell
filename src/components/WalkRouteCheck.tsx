import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { useDisplayPreferences } from '../DisplayPreferences';
import { Pictogram } from './Pictogram';
import { fetchWalkCheck, type WalkCheckResponse } from '../services/api';
import { SeniorSpeechButton } from './SeniorSpeechButton';
import { walkSpeechParts } from '../domain/walkSpeech';

// 11-23 도보 탭: TMAP 보행자 경로를 받은 침수·통제 정보, 침수 예상 구역, 지하보도·계단과 대조한 결과를 보여 준다.
// 버튼을 눌렀을 때만 조회한다(무료 한도 보호). 합성 시연 중에는 실제 조회를 하지 않는다.
const TONE = { blocked: 'walk-check-blocked', caution: 'walk-check-caution', checked: 'walk-check-ok', unverified: 'walk-check-caution' } as const;
const ICON = { block: '⛔', caution: '⚠️', info: 'ℹ️' } as const;
export const WALK_CHECK_TTL_MS = 5 * 60_000;

export function WalkRouteCheck({ destination, synthetic }: { destination?: { lat: number; lng: number }; synthetic: boolean }) {
  const { mockData, selectedShelter } = useAppContext();
  // 12-07 휠체어·유모차: 계단 없는 길(TMAP 계단 제외). 장애인 모드면 처음부터 켜 둔다.
  const { a11y, voiceGuide } = useDisplayPreferences();
  const [stairFree, setStairFree] = useState(a11y.on);
  const [state, setState] = useState<{ loading: boolean; result?: WalkCheckResponse; error?: string; receivedAt?: number }>({ loading: false });
  // 11-23 Codex 지적: 출발·도착 좌표가 바뀌거나 연결이 끊기면 이전 검사 결과·늦게 온 응답을 버린다.
  // 11-24 Codex 점검: 위험 자료가 갱신되거나 시간이 지나도 이전 결과가 남았다 → 자료 갱신 시 무효화 + 5분 유효(차량 경로와 같은 기준).
  const from = mockData.userLocation, dataKey = `${mockData.aiAnalysis.level}|${mockData.riskZones.map(z => z.id).join('+')}`;
  const scope = [from.lat, from.lng, destination?.lat, destination?.lng].map(v => typeof v === 'number' ? v.toFixed(5) : '').join(',') + '|' + dataKey + (stairFree ? '|nostairs' : '');
  const current = useRef(scope); current.current = scope;
  useEffect(() => setState({ loading: false }), [selectedShelter?.id, synthetic, scope]);
  useEffect(() => { const off = () => setState({ loading: false }); window.addEventListener('offline', off); return () => window.removeEventListener('offline', off); }, []);
  // 11-24 검토: 서버 시각(checkedAt)과 휴대폰 시계를 비교해 시계가 빠른 폰에서는 받자마자 만료됐다 → 받은 시각(휴대폰 기준)부터 5분.
  const checkedAt = state.result?.ok && state.receivedAt ? state.receivedAt : NaN;
  useEffect(() => {
    if (!Number.isFinite(checkedAt)) return;
    const left = checkedAt + WALK_CHECK_TTL_MS - Date.now();
    const expire = () => setState(s => s.result?.ok && s.receivedAt === checkedAt ? { loading: false, error: '도보 검사 결과가 5분이 지나 만료됐어요. 다시 검사하세요.' } : s);
    if (left <= 0) { expire(); return; }
    const t = setTimeout(expire, left); return () => clearTimeout(t);
  }, [checkedAt]);
  if (!destination) return null;
  if (synthetic) return <div className="walk-check"><p className="inline-warning">합성 시연 중에는 실제 도보 경로를 검사하지 않아요.</p></div>;
  const run = () => {
    const asked = scope;
    setState({ loading: true });
    fetchWalkCheck(from, destination, stairFree).then(result => { if (current.current === asked) setState({ loading: false, result, receivedAt: Date.now() }); }, error => { if (current.current === asked) setState({ loading: false, error: error instanceof Error ? error.message : '도보 경로 검사에 실패했습니다.' }); });
  };
  const r = state.result;
  return <div className="walk-check" aria-live="polite">
    {/* 12-07 사용자: 글을 줄이고 그림으로 → 국제 장애인 기호 + "계단 없이"(켜고 끄는 단추 모양) */}
    <label className={`walk-check-stairs${stairFree ? ' on' : ''}`} title="휠체어·유모차용: 계단을 뺀 길로 찾아요"><input type="checkbox" checked={stairFree} onChange={e => setStairFree(e.target.checked)} disabled={state.loading} aria-label="계단 없는 길로 찾기 (휠체어·유모차)" /><Pictogram name="accessible" size={28} /><span aria-hidden="true">계단 없이</span></label>
    {!r?.ok && <button className="secondary-button walk-check-run" onClick={run} disabled={state.loading}><ShieldAlert size={20} />{state.loading ? '도보 경로 검사 중…' : '도보 경로 침수 검사하기'}</button>}
    {state.error && <p role="alert" className="inline-warning">{state.error}</p>}
    {r && 'message' in r && <p className="inline-warning">{r.message}</p>}
    {r?.ok && <section className={`walk-check-result ${TONE[r.status]}`}>
      {/* 12-07 위원 B: 장애인 모드면 경로 위 위험 구간·계단·지하보도를 소리로(자동 읽기를 켰으면 결과가 오자마자) */}
      {a11y.on && <div className="standard-speech walk-check-speech"><SeniorSpeechButton auto={voiceGuide} parts={walkSpeechParts(r)} /></div>}
      {r.stairFree && (() => { const left = r.findings.some(f => f.kind === 'stairs'); return <p className={`walk-check-stairfree${left ? ' left' : ''}`} role="status"><Pictogram name="accessible" size={24} />{left ? '계단 남음 · 확인' : '계단 없는 길'}</p>; })()}
      {r.detour && <div className="route-detour-banner" role="status">
        <strong>{r.status === 'unverified' ? '↪ 막힌 구간을 피한 길 · 다른 위험은 확인 못 함' : '↪ 위험 구간을 피해 돌아가는 길이에요'}</strong>
        <span>피한 곳: {r.detour.avoided.join(', ')}{r.detour.extraM > 0 ? ` · 약 ${r.detour.extraM >= 1000 ? `${(r.detour.extraM / 1000).toFixed(1)}km` : `${Math.round(r.detour.extraM / 10) * 10}m`} 더 걸어요` : ''}</span>
      </div>}
      <h4>{r.title}</h4>
      <p className="walk-check-meta">걸어서 약 {r.minutes}분 · {r.distanceM >= 1000 ? `${(r.distanceM / 1000).toFixed(1)}km` : `${r.distanceM}m`} · 구간 {r.checkedLegs}개 검사{r.severeRain ? ' · 강한 비 기준' : ''}</p>
      {r.findings.length ? <ul className="walk-check-findings">{r.findings.slice(0, 6).map((f, i) => <li key={i} className={`walk-finding-${f.level}`}><span aria-hidden="true">{ICON[f.level]}</span> {f.text}</li>)}</ul>
        : <p>받은 통제·제보, 침수 예상 구역, 지하보도와 겹치는 구간을 찾지 못했어요.</p>}
      {r.detour && r.detour.turns.length > 0 && <details className="route-detour-turns" open><summary>돌아가는 길 안내 ({r.detour.turns.length}단계)</summary>
        <ol>{r.detour.turns.map((t, i) => <li key={i}>{t}</li>)}</ol>
        <small>카카오맵 도보 길찾기는 이 우회 경로를 모르고 다시 계산해요. 위험 구간 근처에서는 이 안내를 따라가세요.</small>
      </details>}
      {r.status === 'blocked' && <p className="walk-check-advice"><strong>다른 대피시설을 고르거나 높은 곳으로 먼저 이동하세요.</strong></p>}
      <details><summary>검사 범위와 한계</summary><ul>{r.limits.map(l => <li key={l}>{l}</li>)}</ul><small>출처: {r.source} · {new Date(r.checkedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 검사</small></details>
      <button className="link-button" onClick={run} disabled={state.loading}>{state.loading ? '다시 검사 중…' : '다시 검사'}</button>
    </section>}
  </div>;
}
