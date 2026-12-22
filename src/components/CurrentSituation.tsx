import React from 'react';
import { TrafficLight } from './TrafficLight';
import {citizenRiskHeadline} from '../domain/citizenPresentation';
import type { AIRiskAnalysis } from '../types';
import type { HomeDisclosure } from '../domain/homePresentation';
import { riskActionForDisplay, riskStageCaution } from '../domain/riskCommunication';
import type { AlertCheck } from '../domain/alertRelevance';
import { AlertCheckDetails, alertCheckLeads, combinedLight, EasyAlertLine } from './AlertCheckCard';
import { UserCheck } from 'lucide-react';
import { overrideAction, overrideLine, overrideRaises, type PublicLevelOverride } from '../domain/levelOverride';
// 11-19 2단계 판단(내 지역 재난문자 → 위험/주의)이 걸리면 같은 신호등 카드에서 보여 준다. 줄 수는 그대로 3줄.
export function CurrentSituation({risk,disclosure,check,operator}:{risk:AIRiskAnalysis;disclosure:HomeDisclosure;check?:AlertCheck;operator?:PublicLevelOverride|null}){
 const fired=check?.state==='triggered'?check:null;
 // 11-22: 재난문자 판단이 '주의'인데 기존 판단이 위험·경계로 더 높으면, 제목·할 일도 더 높은 기존 판단을 따른다(신호등과 같게). 근거 접이식은 그대로 보여 준다.
 const base=check?combinedLight(risk,check):risk.level;
 // 12-07 관제 담당자가 올린 단계(올리기만·3시간): 자동 단계보다 높을 때만 신호등·제목·할 일을 이끈다.
 const raised=operator&&overrideRaises(base,operator)?operator:null;
 const triggered=!raised&&fired&&alertCheckLeads(risk,fired)?fired:null;
 const light=raised?raised.level:base;
 const elevated=light==='위험'||light==='경계';
 const pending=disclosure.pending&&!elevated&&!triggered&&!raised;
 const headline=pending?'자료 확인 중':raised?citizenRiskHeadline(raised.level):triggered?(triggered.level==='위험'?citizenRiskHeadline('위험'):citizenRiskHeadline('주의')):citizenRiskHeadline(risk.level);
 const flags=disclosure.badges.filter(label=>label!=='수위 유역 미확인'&&label!=='수위 표준유역 참고');
 return <section className={`current-situation ${elevated?'elevated':''}${triggered?' alert-checked level-'+(triggered.level==='위험'?'danger':'prepare'):''}${raised?' operator-raised':''}`} aria-label="현재 위험 판단" role="status" data-light={light}>
  <div className="current-situation-heading"><TrafficLight level={pending?'판단 보류':light}/><h2>{headline}</h2></div>
  {raised&&<p className="current-operator-line"><UserCheck size={18} aria-hidden="true"/>{overrideLine(raised)}</p>}
  <p className="current-action">{pending?'공식 재난문자와 현장 통제를 확인하세요.':raised?overrideAction(raised.level):triggered?triggered.action:riskActionForDisplay(risk)}</p>
  {triggered?<p className="current-caution current-brief">{triggered.brief}</p>:riskStageCaution(risk.level)&&<p className="current-caution">{riskStageCaution(risk.level)}</p>}
  {fired&&<EasyAlertLine check={fired}/>}
  {fired&&<AlertCheckDetails check={fired}/>}
  {/* 자료가 빠졌을 때만 한 줄로(안전 판단에 필요한 정보라 숨기지 않는다). 유역 관련 표시는 홈에서 뺀다(근거는 더보기·관제). */}
  {!triggered&&flags.length>0&&<p className="current-flags-line" aria-label="미확인 자료와 판단 범위">{flags.join(' · ')}</p>}
  {/* 11-23 홍수위험지도 침수 예상 구역: 한 줄만. 단계를 올렸으면 그 사실을 함께 적는다. */}
  {risk.floodZone&&<p className="current-flood-line">큰비 때 잠길 수 있는 곳 · 예상 {risk.floodZone.depthLabel}{risk.floodZone.raised?' · 그래서 한 단계 올렸어요':''}</p>}
 </section>;
}
