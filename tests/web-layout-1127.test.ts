// 11-27 관제 웹 화면 정리: 겹치는 지도 이름표, 시설 확인 상자 여백, 선택 사건 테두리, 묶음 분석 아래 간격, 전국 카드 제목 줄바꿈.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {declutterOffsets} from '../src/domain/labelDeclutter';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('지도 이름표: 겹치면 이미 놓인 이름표 아래로 내리고, 안 겹치면 그대로', () => {
  const box = (left: number, top: number) => ({left, top, width: 120, height: 24});
  assert.deepEqual(declutterOffsets([box(0, 0), box(500, 0)]), [0, 0]);
  const dy = declutterOffsets([box(0, 0), box(30, 10), box(60, 20)]);
  assert.equal(dy[0], 0);
  assert.equal(dy[1], 0 + 24 + 3 - 10);
  assert.equal(dy[2], 27 + 24 + 3 - 20, '둘째가 내려간 자리 아래로');
  assert.deepEqual(declutterOffsets([{left: 0, top: 0, width: 0, height: 0}, box(0, 0)]), [0, 0], '숨은 이름표는 무시');
});

test('지도 이름표 비키기는 지도를 움직일 때마다 다시 계산하고 정리 때 해제한다', () => {
  const map = read('../src/control/ControlMap.tsx');
  assert.match(map, /m\.event\?\.addListener\(map\.current,'idle',idle\)/);
  assert.match(map, /m\.event\?\.removeListener\(map\.current,'idle',idle\)/);
});

test('사건 보드·묶음·전국 카드 CSS 정리', () => {
  const inc = read('../src/control/incident.css');
  assert.match(inc, /\.facility-checks\{[^}]*padding:10px 12px/);
  assert.match(inc, /\.incident-list ul\{[^}]*padding:3px[^}]*overflow:auto/, '선택 테두리가 스크롤 상자에 잘리지 않게');
  assert.match(read('../src/control/cluster-1119.css'), /\.cluster-panel\{margin-top:12px;margin-bottom:16px\}/);
  assert.match(read('../src/dashboard-national.css'), /\.control-main \.desk-card\.national-live-card>header[^{]*\{display:block\}/);
});
