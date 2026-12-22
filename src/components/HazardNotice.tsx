import React from 'react';
import {TriangleAlert,Waves} from 'lucide-react';
import type {RiskZone} from '../types';
export function HazardNotice({zone,synthetic=false}:{zone:RiskZone;synthetic?:boolean}){
 const flood=zone.type==='침수',Icon=flood?Waves:TriangleAlert;
 return <article className={`hazard-emphasis ${flood?'is-flood':''}`}><div className="hazard-emphasis-heading"><Icon size={32} aria-hidden="true"/><span>{synthetic?'합성 시연 · ':''}{flood?'침수 정보':'통제·위험 정보'}</span></div><h3>{zone.name}</h3><p className="hazard-emphasis-description">{synthetic?'시연 내용: ':'수신 내용: '}{zone.description}</p><strong>{synthetic?'침수·위험 구간 진입 금지 · 시연':'현장 통제 우선 · 현재 상태 별도 확인'}</strong><small>{synthetic?'합성 시연 · 실제 침수 관측이 아니에요.':zone.source||'출처 미확인'}{zone.approximate?' · 정확한 범위 미확인':''}</small></article>;
}
