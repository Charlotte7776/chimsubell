// 11-19 관제 "묶음 분석"(본선 멘토 A: 쏟아지는 제보·소식에서 공통점을 찾아 지역을 특정하라).
// 1) 모으기: 최근 6시간 시민 제보 + 재난문자(AI 해석 장소 좌표)
// 2) 묶기(규칙): 300m 안 + 3시간 안이면 같은 덩어리(연결 묶기)
// 3) 정리: 한 줄 요약(규칙 문장, 서버에서 AI가 더 자연스러운 문장·중복 합치기로 덮어쓸 수 있음)
// 4) 순위: 제보 수 + 공식 문자 겹침 + 사진
// 5) 확정은 담당자(사건 등록/무시). 이 함수는 판단을 내리지 않는다.
import { kmBetween } from './alertRelevance';

export const CLUSTER_POLICY = { radiusKm: 0.3, gapHours: 3, windowHours: 6, minSignals: 2 } as const;

export type Signal = {
  id: string; kind: 'report' | 'alert'; at: string; lat: number; lng: number;
  /* 제보 종류(침수·통제·맨홀 역류 등) 또는 문자 조치(통제·금지·대피·범람·침수) */
  label: string; text: string; place?: string; photos?: number;
};
export type SignalCluster = {
  id: string; lat: number; lng: number; radiusM: number; signals: Signal[];
  reports: number; alerts: number; photos: number; firstAt: string; lastAt: string;
  place: string; summary: string; priority: number;
};

export function clusterSignals(signals: Signal[], now = Date.now(), policy = CLUSTER_POLICY): SignalCluster[] {
  const since = now - policy.windowHours * 3600000;
  const list = signals.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lng) && Date.parse(s.at) >= since && Date.parse(s.at) <= now + 300000)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // 연결 묶기(union-find): 거리·시간 조건을 만족하는 쌍을 같은 덩어리로.
  const parent = list.map((_, i) => i);
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (Math.abs(Date.parse(list[j].at) - Date.parse(list[i].at)) > policy.gapHours * 3600000) continue;
    if (kmBetween(list[i], list[j]) <= policy.radiusKm) parent[find(j)] = find(i);
  }
  const groups = new Map<number, Signal[]>();
  list.forEach((s, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), s]); });
  const out: SignalCluster[] = [];
  for (const g of groups.values()) {
    // 11-24 Codex 점검: 문자 하나의 장소 두 곳을 독립 신호로 세어 문자 1건만으로 묶음이 생겼다 → 원문(문자 ID) 기준으로 센다.
    const sourceOf = (s: Signal) => s.kind === 'alert' ? 'alert:' + (s.id.split(':')[1] ?? s.id) : s.id;
    if (new Set(g.map(sourceOf)).size < policy.minSignals) continue;
    const lat = g.reduce((a, s) => a + s.lat, 0) / g.length, lng = g.reduce((a, s) => a + s.lng, 0) / g.length;
    const radiusM = Math.max(150, Math.round(Math.max(...g.map(s => kmBetween({ lat, lng }, s))) * 1000) + 80);
    const reports = g.filter(s => s.kind === 'report'), alerts = [...new Map(g.filter(s => s.kind === 'alert').map(s => [sourceOf(s), s])).values()];
    const photos = reports.reduce((a, s) => a + (s.photos ?? 0), 0);
    const firstAt = g[0].at, lastAt = g[g.length - 1].at;
    const place = alerts.find(a => a.place)?.place ?? reports.find(r => r.place)?.place ?? '이 지역';
    const priority = reports.length + (alerts.length ? 3 : 0) + Math.min(2, photos * 0.5);
    out.push({ id: 'cluster:' + g.map(s => s.id).sort().join('+').slice(0, 120), lat, lng, radiusM, signals: g, reports: reports.length, alerts: alerts.length, photos, firstAt, lastAt, place,
      summary: clusterSummary({ place, reports, alerts, photos, firstAt, lastAt }), priority });
  }
  return out.sort((a, b) => b.priority - a.priority || Date.parse(b.lastAt) - Date.parse(a.lastAt));
}

/* 규칙 한 줄 요약: "고현천 하상도로 주변 · 침수 제보 4건 + 통제 문자 1건 · 30분 사이 · 사진 2장" */
export function clusterSummary({ place, reports, alerts, photos, firstAt, lastAt }: { place: string; reports: Signal[]; alerts: Signal[]; photos: number; firstAt: string; lastAt: string }): string {
  const top = (xs: Signal[]) => { const c = new Map<string, number>(); xs.forEach(x => c.set(x.label, (c.get(x.label) ?? 0) + 1)); return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const mins = Math.max(1, Math.round((Date.parse(lastAt) - Date.parse(firstAt)) / 60000));
  const span = mins < 60 ? `${mins}분 사이` : `${Math.round(mins / 6) / 10}시간 사이`;
  const parts = [`${place} 주변`];
  const counts = [reports.length ? `${top(reports) ?? ''} 제보 ${reports.length}건`.trim() : '', alerts.length ? `${(top(alerts) ?? '').split('·')[0]} 문자 ${alerts.length}건`.trim() : ''].filter(Boolean);
  parts.push(counts.join(' + '));
  parts.push(span);
  if (photos) parts.push(`사진 ${photos}장`);
  return parts.join(' · ');
}
