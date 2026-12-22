import React from 'react';
import { Waves, CircleHelp } from 'lucide-react';
import { useAppContext } from '../AppContext';
import type { LiveRiver } from '../types';
import { receiptTime } from './DataReceptionCard';
import { displayNumber } from './RiskEvidence';
import { isFresh, RISK_POLICY } from '../domain/risk';
import { riverReferenceLabel } from '../domain/river';

export function RiverEvidenceView({ river, pending = false, now = Date.now(), offline=false }: { river: LiveRiver; pending?: boolean; now?: number; offline?:boolean }) {
  const fresh = !offline && river.ok && Number.isFinite(river.waterLevel) && isFresh(river.observedAt,RISK_POLICY.maxRiverAgeMinutes,now);
  const criterion = river.thresholdValidation === 'verified' ? '원본 기준값 확인'
    : river.thresholdValidation === 'invalid-order' ? '기준수위 순서 불일치' : '기준수위 미확인';
  return <details className="river-evidence" aria-label="수위 관측·검증 근거">
    <summary><Waves size={17}/><strong>수위 관측·검증 근거</strong><span>{pending ? fresh ? '관측 수신 · 갱신 중' : '수위 조회 중' : fresh ? '관측 수신' : '수신·시각 확인 필요'}</span></summary>
    <div className="river-evidence-body">
      {pending && <p role="status">수위 기관 응답을 기다리고 있습니다. 강수·시설 등 먼저 도착한 자료는 이미 표시되며, 이전 수위가 있다면 원래 관측시각을 유지합니다.</p>}
      <p><strong>{river.stationName || '관측소 미확인'}</strong>{river.riverName && ` · ${river.riverName}`}{river.stationCode && ` · 코드 ${river.stationCode}`}</p>
      <p>원본 관측 시각 {receiptTime(river.observedAt)} · 수위 {displayNumber(river.waterLevel,2)}m{river.distanceKm !== undefined && ` · 직선 ${river.distanceKm}km`}</p>
      <p>{river.source || '홍수통제소 수위'}{river.transport === 'nakdong-public' && ' · 표준 API 연결 실패 시 공식 공개 자료로 대체 수신'}</p>
      <p className="river-raw-note">실시간 원시 관측이며 보정 전 자료일 수 있습니다. 관측소 수위는 내 위치의 침수 깊이가 아닙니다.</p>
      <p>관측소 기준수위 대비: <strong>{fresh ? riverReferenceLabel(river.status) : '최신 단계 미확인 · 지연·시각 확인 필요'}</strong></p>
      <p className="river-raw-note">관측값을 기준수위와 비교한 참고 상태입니다. 공식 홍수특보·재난문자 발령이나 내 위치의 안전 판정이 아닙니다. 하한은 포함하고 다음 단계 기준은 포함하지 않습니다.</p>
      <h3>관측소 원본 기준수위</h3>
      <div className="river-thresholds"><span>관심 ATTWL<strong>{displayNumber(river.thresholds?.attention,2)}m</strong></span><span>주의 WRNWL<strong>{displayNumber(river.thresholds?.warning,2)}m</strong></span><span>경계 ALMWL<strong>{displayNumber(river.thresholds?.alarm,2)}m</strong></span><span>심각 SRSWL<strong>{displayNumber(river.thresholds?.severe,2)}m</strong></span></div>
      <p className="river-validation-note"><CircleHelp size={15}/>{criterion}{river.thresholdValidation === 'invalid-order' && ' · 확인 전에는 위험점수에서 제외합니다. 계획홍수위로 임의 대체하지 않습니다.'}</p>
      {river.thresholdEvidence && <div className="river-criteria-evidence">
        <p>{river.thresholdEvidence.reason}</p>
        <p>기준값 조회 시각 {receiptTime(river.thresholdEvidence.fetchedAt)}</p>
        {river.thresholdEvidence.originalMapThresholds && <p>지도 목록 원본: 주의 {displayNumber(river.thresholdEvidence.originalMapThresholds.warning,2)}m · 경계 {displayNumber(river.thresholdEvidence.originalMapThresholds.alarm,2)}m · 심각 {displayNumber(river.thresholdEvidence.originalMapThresholds.severe,2)}m. 상세 그래프 기준과 구분해 보관합니다.</p>}
        <a href={river.thresholdEvidence.sourceUrl} target="_blank" rel="noreferrer">기준수위 공식 원본 확인</a>
      </div>}
      <h3>조회 위치와 관측소의 유역 연결</h3>
      <p>{river.basinVerification?.reason || '확인된 유역 연결 근거가 없습니다. 인근 관측값만으로 지역 위험을 확정하지 않습니다.'}</p>
      {!river.basinMatched && <p className="river-validation-note">관측소 하천명이 확인되어도 조회 위치의 동일 유역을 의미하지 않습니다. 수신 수위는 위험점수에서 제외합니다.</p>}
      {river.sourceUrl && <a href={river.sourceUrl} target="_blank" rel="noreferrer">제공기관 수위 자료 확인</a>}
      {river.basinVerification?.sourceUrl && <a href={river.basinVerification.sourceUrl} target="_blank" rel="noreferrer">{river.basinMatched ? '확인된 유역 근거 확인' : '유역 검토 자료 확인 · 점수 적용 근거 아님'}</a>}
    </div>
  </details>;
}
export function RiverEvidence() {
  const { liveData, liveLoadingSources, demoState, trainingStep } = useAppContext();
  if (!liveData || demoState !== '평상시' || trainingStep !== null) return null;
  return <RiverEvidenceView river={liveData.river} pending={liveLoadingSources.river} offline={!navigator.onLine}/>;
}
