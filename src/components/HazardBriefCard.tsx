import React from 'react';
import { Waves, Mountain, Construction, CarFront, Flame, Snowflake, Users, PartyPopper, Ban, TrafficCone, ShieldCheck, MessageSquareText, BadgeCheck, Siren, FlaskConical, Clock, DoorOpen, History } from 'lucide-react';
import { CAUSE_LABEL, type HazardCause } from '../domain/hazardBrief';
import type { HazardCard, HazardSource } from '../domain/hazardCard';

// 11-24 위험지도 카드: 그림 기호(원인) + 심각도 띠 + 출처 + 한 줄(이름 / 정도·방향) + 시간, 원문은 접어서.
const CAUSE_ICON: Record<HazardCause, React.ComponentType<{ size?: number }>> = { 침수: Waves, 토사: Mountain, 공사: Construction, 사고: CarFront, 화재: Flame, 결빙: Snowflake, 집회: Users, 행사: PartyPopper, 지하차도: Ban, 대피: DoorOpen, 통제: TrafficCone };
const SOURCE_ICON: Record<HazardSource, React.ComponentType<{ size?: number }>> = { official: ShieldCheck, citizen: MessageSquareText, operator: BadgeCheck, alert: Siren, demo: FlaskConical, past: History };

export function HazardCardView({ card, simpleText }: { card: HazardCard; simpleText?: string }) {
  const Icon = CAUSE_ICON[card.cause], Src = SOURCE_ICON[card.source];
  return <div className="hazard-brief" data-cause={card.cause} data-severity={card.severity} data-source={card.source}>
    <span className="hazard-brief-icon" aria-hidden="true"><Icon size={26}/></span>
    <div className="hazard-brief-text">
      <div className="hazard-brief-tags">
        <span className="hazard-sev">{card.severityLabel}</span>
        <span className="hazard-src"><Src size={13}/>{card.sourceLabel}</span>
      </div>
      <strong>{simpleText ?? card.title}</strong>
      {!simpleText && <p className="hazard-brief-effect"><b>{card.effect}</b>{card.where ? ` · ${card.where}` : ''}{!card.flood ? ` · ${CAUSE_LABEL[card.cause]}` : ''}</p>}
      {card.timeText && <p className="hazard-brief-time"><Clock size={13}/>{card.timeText}</p>}
      {card.raw && <details className="hazard-brief-raw"><summary>원문 보기</summary><p>{card.raw}</p></details>}
    </div>
  </div>;
}
