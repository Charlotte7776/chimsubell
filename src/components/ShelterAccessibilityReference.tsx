import React from 'react';
import {isDatedShelterAccessibility,type DatedShelterAccessibility} from '../domain/shelterAccessibility';
export function ShelterAccessibilityReference({reference}:{reference?:DatedShelterAccessibility}) {
 if(!isDatedShelterAccessibility(reference))return <p>접근성 자료 미연계 · 현재 접근 가능 여부 미확인</p>;
 return <div className="shelter-accessibility-reference">
  <p>인천시 접근성 참고자료 · 2025년 3월 기준 · 현재 접근 미확인</p>
  <p>과거자료 상세 시설: {reference.detailBuilding||'미기재'}</p>
  <p>출입구 접근성 원문: {reference.entranceAccessibility||'미기재'} · 장애인 화장실 원문: {reference.accessibleToilet||'미기재'}</p>
  <p>과거 편의시설 정보이며 휠체어 전 구간 접근·출입구 위치·현재 개방·빈자리를 확인한 자료가 아닙니다.</p>
  <small><a href={reference.sourceUrl} target="_blank" rel="noreferrer">출처: 인천광역시 · 공공누리 출처표시</a></small>
 </div>;
}
