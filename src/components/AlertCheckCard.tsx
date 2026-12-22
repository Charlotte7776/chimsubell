import React from 'react';
import { useAppContext } from '../AppContext';
import { useOfficialAlertFeed } from './OfficialAlertFeed';
import { alertCheck, type AlertCheck } from '../domain/alertRelevance';
import { alertTimeLabel } from '../domain/officialAlertFeed';
import type { AIRiskAnalysis } from '../types';
import type { EasyAlert } from '../domain/easyAlert';
// 쉬운 말 줄의 모양은 a11y-1115.css(앱 전체에서 불러옴)에 있다. 시험이 이 파일을 직접 불러오므로 CSS를 여기서 불러오지 않는다.

/* 11-19 2단계 위험 판단: 내 지역 침수 관련 재난문자(1차) + 이 위치 자료(2차) → 위험 / 주의.
   별도 카드 없이 기존 신호등 카드 안에서 보여 준다(한 화면 원칙). 시연·훈련 중에는 판단하지 않는다. */
export function useAlertCheck(): AlertCheck {
  const { mockData, demoState, trainingStep } = useAppContext();
  const feed = useOfficialAlertFeed();
  if (demoState !== '평상시' || trainingStep !== null) return { state: 'none', matches: [] };
  return alertCheck(feed.allItems ?? [], mockData.aiAnalysis, mockData.userLocation, feed.regionName, Date.now());
}

/* 신호등 카드에 쓸 표시값. 주의는 노란 불(주의 색), 위험은 빨간 불. 기존 단계가 더 높으면 그대로 둔다. */
export function combinedLight(risk: AIRiskAnalysis, check: AlertCheck): AIRiskAnalysis['level'] {
  if (check.state !== 'triggered') return risk.level;
  if (check.level === '위험') return '위험';
  return risk.level === '위험' || risk.level === '경계' ? risk.level : '주의';
}

/* 11-22: 재난문자 판단이 화면 제목·할 일을 이끄는지. '위험'이면 항상, '주의'면 기존 판단이 위험·경계가 아닐 때만. */
export function alertCheckLeads(risk: AIRiskAnalysis, check: AlertCheck): boolean {
  if (check.state !== 'triggered') return false;
  return check.level === '위험' || !(risk.level === '위험' || risk.level === '경계');
}

/* 11-23 어르신용 쉬운 말: 걸린 문자 중 가장 최근, 검사를 통과한 쉬운 문장 한 줄 + 영어 보기. 원문은 아래 "왜 그런가요?"에 그대로 있다. */
export function easyOfCheck(check: AlertCheck | null | undefined): EasyAlert | null {
  if (!check || check.state !== 'triggered') return null;
  const m = [...check.matches].filter(x => x.message.easy).sort((a, b) => Date.parse(b.message.issuedAt) - Date.parse(a.message.issuedAt))[0];
  return m?.message.easy ?? null;
}
export function EasyAlertLine({ check }: { check: AlertCheck | null | undefined }) {
  const easy = easyOfCheck(check);const [en, setEn] = React.useState(false);
  if (!easy) return null;
  return <div className="easy-alert" data-act={easy.act}>
    <p className="easy-alert-ko">{easy.ko}</p>
    <div className="easy-alert-meta"><small>AI가 쉽게 바꾼 문장 · 원문 우선(아래 "왜 그런가요?")</small>{easy.en && <button type="button" aria-pressed={en} onClick={() => setEn(v => !v)} lang="en">English</button>}</div>
    {en && easy.en && <p className="easy-alert-en" lang="en">{easy.en} <small>(AI translation · official Korean message prevails)</small></p>}
  </div>;
}
/* "왜 그런가요?" 접이식: 자세한 근거와 해당 문자 원문. 기본은 접혀 있다. */
export function AlertCheckDetails({ check, now = Date.now() }: { check: AlertCheck; now?: number }) {
  if (check.state !== 'triggered') return null;
  return <details className="alert-check-details"><summary>왜 그런가요?</summary>
    <p>{check.why.join(' · ')}</p>
    <ul>{check.matches.slice(0, 3).map(m => <li key={m.message.id}><time dateTime={m.message.issuedAt}>{alertTimeLabel(m.message.issuedAt, now)}</time> {m.message.text}</li>)}</ul>
  </details>;
}
