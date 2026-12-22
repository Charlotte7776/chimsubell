import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { nearbyArchive, type ArchiveFacility } from '../src/control/controlFixtures';
import { OpsFlowIntro } from '../src/control/OpsFlowIntro';
import { RegionDetailRow } from '../src/control/RegionDetailRow';

const f = (id: string, lat: number, lng: number): ArchiveFacility => ({ id, name: id, address: '', province: '경상남도', district: '거제시', lat, lng, regionStatus: 'matched' });

test('대피시설 기본 범위: 조회 위치 반경 안만, 가까운 순', () => {
  const geoje = { lat: 34.8806, lng: 128.6211 };
  const rows = nearbyArchive([f('far-wonju', 37.34, 127.92), f('b', 34.89, 128.63), f('a', 34.881, 128.622)], geoje);
  assert.deepEqual(rows.map(r => r.id), ['a', 'b']);
  assert.ok(rows[0].distanceKm! < rows[1].distanceKm!);
});

test('인증 전 사건·제보 화면은 처리 흐름 4단계와 시연 데이터 링크를 보여 준다', () => {
  for (const kind of ['incident', 'report'] as const) {
    const html = renderToStaticMarkup(React.createElement(OpsFlowIntro, { kind }));
    for (const step of ['접수', '확인', '조치', '완료']) assert.match(html, new RegExp(step));
    assert.match(html, /시연 데이터로 보기/);
  }
});

test('주변 위험정보 0건은 한 줄 띠로 줄이되 "안전을 뜻하지 않음"은 남긴다', () => {
  const html = renderToStaticMarkup(React.createElement(RegionDetailRow, { zones: [], shelters: [], synthetic: false, onAllShelters: () => {} }));
  assert.match(html, /region-detail-zero/);
  assert.match(html, /안전을 뜻하지 않음/);
});
