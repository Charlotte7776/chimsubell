import React from 'react';
// 11-23 관제 화면 개편: 위험 단계는 색만이 아니라 모양으로도 구분(낮음 ● · 주의 △ · 경계 ◆ · 위험 ⬣ · 판단 보류 ?).
export const RISK_SHAPES: Record<string, string> = { 낮음: '●', 주의: '△', 경계: '◆', 위험: '⬣' };
export function RiskShape({ level }: { level?: string }) { return <span className="control-risk-shape" aria-hidden="true">{RISK_SHAPES[level ?? ''] ?? '?'}</span>; }
