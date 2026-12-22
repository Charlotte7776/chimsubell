// 11-23 사건 보고서 초안(종료·중간). 사건 하나의 기록(근거·처리 이력·연결 일지)만으로 지자체 보고 양식 초안을 만든다.
// 담당자·처리자 이름은 넣지 않는다. 초안은 저장하지 않고 담당자가 고쳐 쓴다(B2G: 사후 보고 업무 시간 단축).
import { INCIDENT_STATES, stateLabel, type Incident, type JournalEntry } from './incidentRules';

export const INCIDENT_SOURCE_LABEL: Record<Incident['source'], string> = { rain: '강수 자동 접수', warning: '기상특보 자동 접수', river: '하천 수위 자동 접수', alert: '재난문자 자동 접수', report: '시민 제보', manual: '담당자 직접 등록' };
const SEVERITY_LABEL: Record<Incident['severity'], string> = { high: '심각', medium: '주의', low: '관심' };
const kstTime = (iso?: string) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? new Date(t + 9 * 3600_000).toISOString().slice(5, 16).replace('T', ' ') : '시각 미상'; };
const clean = (s: unknown, n = 200) => String(s ?? '').replace(/[<>\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export type IncidentReportInput = { incident: Incident; journal: ReadonlyArray<JournalEntry> };
/** AI에 보낼 사실 목록. 이름(actor·assignee)은 빼고, 이 사건에 연결된 일지만. */
export function incidentFacts({ incident: i, journal }: IncidentReportInput): string {
  const closed = i.state === 'closed' ? i.history.filter(h => h.state === 'closed').at(-1) : undefined;
  const lines = [
    `사건: ${clean(i.title, 120)}`, `유형: ${INCIDENT_SOURCE_LABEL[i.source] ?? i.source} · 단계 ${SEVERITY_LABEL[i.severity] ?? i.severity}${i.synthetic ? ' · 합성 시연 자료' : ''}`,
    `지역: ${clean(i.regionName, 60)}`, `관측·근거 시각: ${kstTime(i.observedAt)} · 접수: ${kstTime(i.createdAt)}${closed ? ` · 종료: ${kstTime(closed.at)}` : ''}`,
    `현재 상태: ${stateLabel(i.state)}`, `근거: ${clean(i.evidence, 400)}`,
    '처리 이력(시간순):', ...i.history.slice(0, 40).map(h => `- ${kstTime(h.at)} [${stateLabel(h.state)}] ${clean(h.note, 200)}${h.dueAt ? ` (기한 ${kstTime(h.dueAt)})` : ''}`),
  ];
  const linked = journal.filter(e => e.incidentId === i.id).slice(0, 30);
  if (linked.length) lines.push('연결 일지:', ...linked.map(e => `- ${kstTime(e.at)} (${e.kind === 'auto' ? '자동' : e.kind === 'system' ? '시스템' : '담당자'}) ${clean(e.text, 200)}`));
  return lines.join('\n');
}
/** AI 없을 때·실패할 때 쓰는 규칙 초안. 기록에 있는 것만. */
export function ruleIncidentReport({ incident: i, journal }: IncidentReportInput): string {
  const closed = i.state === 'closed';
  const notes = i.history.map(h => `- ${kstTime(h.at)} ${stateLabel(h.state)}: ${clean(h.note, 160)}`);
  const last = i.history.at(-1);
  return [
    `[사건 ${closed ? '종료' : '중간'} 보고] ${clean(i.regionName, 40)} · ${clean(i.title, 80)}${i.synthetic ? ' (합성 시연)' : ''}`,
    '1. 사건 개요', `- 유형: ${INCIDENT_SOURCE_LABEL[i.source]} · 단계 ${SEVERITY_LABEL[i.severity]}`, `- 최초 근거: ${kstTime(i.observedAt)} · ${clean(i.evidence, 200)}`,
    '2. 경과', ...(notes.length ? notes : ['- 기록 없음']),
    '3. 조치 내용', ...(notes.length ? notes.slice(-3) : ['- 기록 없음']),
    `4. 결과`, `- 현재 상태: ${stateLabel(i.state)}${last ? ` (${kstTime(last.at)})` : ''}`,
    '5. 남은 과제', `- ${closed ? '기록 없음' : '종료 전 · 담당자 확인 필요'}`,
    '6. 유의사항', '- 자동 접수·시민 제보는 확인 대상이며 침수 확정·공식 경보가 아닙니다.', `- 연결 일지 ${journal.filter(e => e.incidentId === i.id).length}건 · 초안은 기록과 대조해 고쳐 쓰세요.`,
  ].join('\n');
}
/** 시연 화면에서 보낸 사건을 서버가 다시 다듬는다(합성 자료만, 길이 제한). */
export function cleanDemoIncident(raw: unknown): IncidentReportInput | null {
  const o = (raw ?? {}) as { incident?: Record<string, any>; journal?: unknown };
  const i = o.incident; if (!i || typeof i !== 'object' || i.synthetic !== true || typeof i.title !== 'string') return null;
  const sources = Object.keys(INCIDENT_SOURCE_LABEL); const severities = ['high', 'medium', 'low'];
  const states = INCIDENT_STATES.map(s => s.id) as string[];
  const iso = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : new Date().toISOString());
  const history = Array.isArray(i.history) ? i.history.slice(0, 40).filter((h: any) => h && typeof h.note === 'string').map((h: any) => ({ at: iso(h.at), actor: '', note: clean(h.note, 200), state: states.includes(h.state) ? h.state : 'checking' })) : [];
  const incident: Incident = { id: clean(i.id, 80) || 'demo', key: 'demo', source: sources.includes(i.source) ? i.source : 'manual', severity: severities.includes(i.severity) ? i.severity : 'medium',
    title: clean(i.title, 120), regionName: clean(i.regionName, 60), evidence: clean(i.evidence, 400), observedAt: iso(i.observedAt), createdAt: iso(i.createdAt), updatedAt: iso(i.updatedAt),
    state: states.includes(i.state) ? i.state : 'checking', assignee: '', synthetic: true, history } as Incident;
  const journal: JournalEntry[] = Array.isArray(o.journal) ? (o.journal as any[]).slice(0, 30).filter(e => e && typeof e.text === 'string').map((e, k) => ({ id: String(k), at: iso(e.at), actor: '', kind: ['auto', 'manual', 'system'].includes(e.kind) ? e.kind : 'manual', text: clean(e.text, 200), incidentId: incident.id })) : [];
  return { incident, journal };
}
