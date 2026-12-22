import React, { useEffect, useMemo, useState } from 'react';
import { useAppContext } from '../AppContext';
import { useOfficialAlertFeed } from '../components/OfficialAlertFeed';
import { clusterSignals, type Signal, type SignalCluster } from '../domain/signalClusters';
import { ALERT_RELEVANCE_POLICY } from '../domain/alertRelevance';
import { floodAlertsOnly } from '../domain/officialAlertFeed';
import type { ClusterSummary } from '../server/clusterSummary';
import { ClusterPanel, type ClusterDecision } from './ClusterPanel';
import { confirmedZoneInput, CONFIRMED_ZONE_HOURS } from '../domain/confirmedZones';

/* 11-19 실데이터 관제 묶음 분석: 지역 재난문자(AI 해석 장소) + 운영자 검토 시민 제보(공개 위험 구간) → 묶음.
   AI 정리·사건 등록은 운영자 인증(사건 보드와 같은 값)이 있을 때만. 없으면 규칙 정리와 안내만. */
const TOKEN_KEY = 'rainpath.operatorToken.session';
const token = () => { try { return sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };

export function liveSignals(alerts: ReturnType<typeof useOfficialAlertFeed>, zones: { id: string; type: string; name: string; lat: number; lng: number; observedAt?: string; description: string }[]): Signal[] {
  const out: Signal[] = [];
  // 11-24: 침수와 무관한 재난문자(도로살얼음 등)는 묶음 분석 신호로 쓰지 않는다.
  for (const m of floodAlertsOnly(alerts.allItems ?? [])) for (const p of m.places ?? []) {
    if (p.lat === undefined || p.lng === undefined || !(ALERT_RELEVANCE_POLICY.nearActions as readonly string[]).includes(p.action)) continue;
    out.push({ id: `alert:${m.id}:${p.name}`, kind: 'alert', at: m.issuedAt, lat: p.lat, lng: p.lng, label: p.action, place: p.name, text: m.text });
  }
  for (const z of zones) if (z.id.startsWith('citizen:') && z.observedAt) out.push({ id: z.id, kind: 'report', at: z.observedAt, lat: z.lat, lng: z.lng, label: z.type, text: z.name });
  return out;
}

export function LiveClusterPanel() {
  const { mockData } = useAppContext();
  const feed = useOfficialAlertFeed();
  const signals = useMemo(() => liveSignals(feed, mockData.riskZones), [feed.allItems, mockData.riskZones]); // eslint-disable-line react-hooks/exhaustive-deps
  const clusters = useMemo(() => clusterSignals(signals), [signals]);
  const key = clusters.map(c => c.id).join('|');
  const [summaries, setSummaries] = useState<Record<string, ClusterSummary>>({}), [busy, setBusy] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, ClusterDecision>>({}), [message, setMessage] = useState('');
  useEffect(() => {
    // 11-27 AI 정리는 관리자 키 없이도(공개 경로, 서버가 10분 재사용·시간당 한도). 사건 등록·시민 지도 공개만 관리자 키.
    const t = token(), op = t.length >= 32; if (!clusters.length) return; let live = true; setBusy(true);
    fetch(op ? '/api/operator/clusters/summary' : '/api/clusters/summary', { method: 'POST', headers: { ...(op ? { Authorization: 'Bearer ' + t } : {}), 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, credentials: 'same-origin', body: JSON.stringify({ signals: clusters.flatMap(c => c.signals) }), signal: AbortSignal.timeout(30000) })
      .then(r => r.ok ? r.json() : null).then(v => { if (live && Array.isArray(v?.summaries)) setSummaries(Object.fromEntries(v.summaries.map((s: ClusterSummary) => [s.id, s]))); }).catch(() => {}).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [zoneIds, setZoneIds] = useState<Record<string, string>>({});
  const post = (path: string, t: string, body: unknown) => fetch(path, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', 'X-RainPath-Action': '1' }, credentials: 'same-origin', signal: AbortSignal.timeout(15000), body: JSON.stringify(body) });
  const register = async (c: SignalCluster, summary: string) => {
    const t = token(); if (t.length < 32) { setMessage('사건 등록은 사건 대응 화면에서 운영자 인증 뒤에 할 수 있습니다.'); return; }
    try {
      const r = await post('/api/operator/incidents', t, { title: summary.split(' · ')[0] + ' · 제보 묶음', regionName: mockData.userLocation.address || '조회 지역', evidence: summary, severity: c.alerts ? 'high' : 'medium', actor: '관제 담당자', assignee: '관제 담당자' });
      if (!r.ok) throw Error(); setDecisions(d => ({ ...d, [c.id]: 'registered' }));
    } catch { setMessage('사건 등록에 실패했습니다. 사건 대응 화면에서 다시 시도하세요.'); return; }
    // 11-20 담당자 확인 = 시민 지도 "확인된 위험 구간"(3시간). 원문·AI 요약 전문은 보내지 않는다.
    try {
      const r = await post('/api/operator/zones', t, confirmedZoneInput(c, summary)); const v = r.ok ? await r.json() : null;
      if (!v?.id) throw Error(); setZoneIds(z => ({ ...z, [c.id]: v.id }));
      setMessage(`사건 보드에 등록하고, 시민 지도에 "확인된 위험 구간"으로 ${CONFIRMED_ZONE_HOURS}시간 표시합니다.`);
    } catch { setMessage('사건 보드에는 등록했지만 시민 지도 표시는 실패했습니다. 잠시 뒤 다시 등록하세요.'); }
  };
  const withdraw = async (c: SignalCluster) => {
    const t = token(), id = zoneIds[c.id]; if (t.length < 32 || !id) return;
    try { const r = await post(`/api/operator/zones/${encodeURIComponent(id)}/withdraw`, t, {}); if (!r.ok) throw Error();
      setZoneIds(z => { const n = { ...z }; delete n[c.id]; return n; }); setDecisions(d => ({ ...d, [c.id]: 'withdrawn' })); setMessage('시민 지도에서 내렸습니다. 사건 보드 기록은 남아 있습니다.');
    } catch { setMessage('시민 지도에서 내리지 못했습니다. 다시 시도하세요.'); }
  };
  return <ClusterPanel clusters={clusters} summaries={summaries} decisions={decisions} busy={busy} onRegister={c => void register(c, summaries[c.id]?.summary ?? c.summary)} onIgnore={c => setDecisions(d => ({ ...d, [c.id]: 'ignored' }))}
    onWithdraw={c => zoneIds[c.id] ? void withdraw(c) : undefined} published={zoneIds}
    note={message || (token().length < 32 ? '관리자 키 없이 보는 중 · AI 정리까지 보입니다(사건 등록·시민 지도 공개는 관리자 키)' : undefined)}/>;
}
