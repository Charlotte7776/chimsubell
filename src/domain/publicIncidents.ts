// 11-27 관리자 키 없이 보는 사건 대응 보드(읽기 전용). 심사·견학용으로 자동 접수 사건의 흐름은 보여 주되,
// 시민 제보 원문, 담당자 이름, 처리 메모, 담당자가 쓴 일지는 내보내지 않는다.
import type { Incident, JournalEntry } from './incidentRules';

export const PUBLIC_REPORT_EVIDENCE = '시민 제보 접수 · 원문은 관리자만 봅니다 · 제보만으로 통행 안전을 판단하지 않음';
export const PUBLIC_ACTOR = '담당자';

export function publicIncident(i: Incident): Incident {
  const report = i.source === 'report' || i.source === 'manual';
  return {
    ...i,
    evidence: report ? (i.source === 'report' ? PUBLIC_REPORT_EVIDENCE : '담당자 직접 접수 · 내용은 관리자만 봅니다') : i.evidence,
    assignee: PUBLIC_ACTOR,
    history: i.history.map(h => ({ at: h.at, state: h.state, actor: h.actor === '시스템' ? '시스템' : PUBLIC_ACTOR, note: h.actor === '시스템' ? h.note : '처리 기록 · 메모는 관리자만' })),
  };
}

/** 담당자가 쓴 일지(manual)는 빼고, 자동·시스템 기록만 남긴다. */
export function publicJournal(journal: readonly JournalEntry[]): JournalEntry[] {
  return journal.filter(e => e.kind !== 'manual').slice(-200).map(e => ({ ...e, actor: '시스템' }));
}

export function publicIncidentSnapshot<T extends { incidents: Incident[]; journal: JournalEntry[] }>(s: T): T & { readOnly: true } {
  return { ...s, incidents: s.incidents.map(publicIncident), journal: publicJournal(s.journal), readOnly: true };
}
