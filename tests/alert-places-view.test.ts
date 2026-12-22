// 11-11 AI 재난문자 해석 화면: 형식 검사, 행정구역 제외, 좌표 있는 장소만 지도 참고 핀, 문자 목록에 '참고' 칩 표시.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { alertFeedView, alertPlacesOf, alertReferencePins } from '../src/domain/officialAlertFeed';
import { OfficialAlertPanel } from '../src/components/OfficialAlertFeed';
import type { OfficialMessages } from '../src/server/officialAlerts';

const now = Date.parse('2026-08-17T00:00:00Z');
const places = [
  { name: '상동동 교차로', kind: '교차로', action: '통제·금지', quote: '상동동 교차로 출입 금지', lat: 34.873, lng: 128.62, matched: '상동교차로' },
  { name: '수양동 하나로 마트 앞', kind: '건물·시설', action: '통제·금지', quote: '하나로 마트 앞' },
  { name: '옥포동', kind: '행정구역', action: '대피', quote: '옥포동', lat: 34.89, lng: 128.69 },
  { name: '해외', kind: '교량', action: '주의', quote: 'x', lat: 10, lng: 10 },
  { bad: true },
];
const alerts: OfficialMessages = { state: 'received', source: '행정안전부 긴급재난문자', fetchedAt: new Date(now - 60000).toISOString(), message: '수신', items: [
  { id: 'a', issuedAt: new Date(now - 600000).toISOString(), text: '[거제시] 상동동 교차로, 수양동 하나로 마트 앞 출입 금지', regions: ['경상남도 거제시'], step: '긴급재난', kind: '호우', places: alertPlacesOf(places) as never },
  { id: 'b', issuedAt: new Date(now - 300000).toISOString(), text: '[거제시] 상동동 교차로 통제 지속', regions: ['경상남도 거제시'], step: '안전안내', kind: '호우', places: alertPlacesOf([places[0]]) as never },
] };

test('places are validated: administrative areas, out-of-country coordinates and malformed entries are dropped', () => {
  const p = alertPlacesOf(places)!;
  assert.deepEqual(p.map(x => [x.name, x.lat !== undefined]), [['상동동 교차로', true], ['수양동 하나로 마트 앞', false], ['해외', false]]);
  assert.equal(alertPlacesOf([]), undefined); assert.equal(alertPlacesOf('x'), undefined);
});

test('reference pins include only located places, newest message first, one per name', () => {
  const pins = alertReferencePins(alerts.items);
  assert.deepEqual(pins.map(p => [p.name, p.issuedAt]), [['상동동 교차로', alerts.items[1].issuedAt]]);
  assert.equal(alertFeedView({ result: alerts, now }).pins.length, 1);
  assert.equal(alertFeedView({ result: alerts, synthetic: true, now }).pins.length, 0);
});

test('alert list shows the places as AI reference chips with the original text kept', () => {
  const html = renderToStaticMarkup(React.createElement(OfficialAlertPanel, { view: alertFeedView({ result: alerts, now }), now }));
  assert.match(html, /AI 해석 · 참고/);
  assert.match(html, /상동동 교차로 · 통제·금지/);
  assert.match(html, /수양동 하나로 마트 앞 · 통제·금지 · 위치 미확인/);
  assert.match(html, /\[거제시\] 상동동 교차로, 수양동 하나로 마트 앞 출입 금지/);
  assert.doesNotMatch(html, /옥포동 ·/);
});
