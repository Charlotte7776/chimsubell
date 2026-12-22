// 11-23 전국 표준유역으로 하천 수위 '올리기 전용' 판정 확대.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { WatershedIndex } from '../src/server/watershedIndex';
import { setNationalWatershedIndex, standardWatershedMatch } from '../src/server/standardWatersheds';
import { nearestRiverStation } from '../src/server/riverProvider';

const dir = process.env.WAMIS_DIR || resolve(process.cwd(), '..', '..', '.cache', 'wamis');
const have = existsSync(resolve(dir, 'mgnl_sbsn_bsn.shp'));

test('전국 표준유역: 오송 지하차도와 미호강교, 거제 고현과 독봉교는 같은 유역(5km 안)', { skip: !have && 'WAMIS 파일 없음' }, async () => {
  setNationalWatershedIndex(await WatershedIndex.open(dir));
  try {
    const osong = standardWatershedMatch({ lat: 36.62, lng: 127.34 }, { stationCode: '3011665', coordinates: { lat: 36.62306, lng: 127.35056 }, distanceKm: 1.0 });
    assert.equal(osong?.basinId, '301115'); assert.match(osong!.reason, /미호천하류/);
    assert.equal(standardWatershedMatch({ lat: 34.8806, lng: 128.6211 }, { stationCode: '2503635', coordinates: { lat: 34.87722, lng: 128.63333 }, distanceKm: 1.2 })?.basinId, '250302');
    // 다른 유역(포항 인덕동 냉천 ↔ 형산교 형산강하류)이면 연결하지 않는다
    assert.equal(standardWatershedMatch({ lat: 35.99, lng: 129.4 }, { stationCode: '2101690', coordinates: { lat: 36.01167, lng: 129.37194 }, distanceKm: 3.5 }), undefined);
    // 5km 넘으면 같은 유역이어도 연결하지 않는다
    assert.equal(standardWatershedMatch({ lat: 36.62, lng: 127.34 }, { stationCode: '3011687', coordinates: { lat: 36.56, lng: 127.29 }, distanceKm: 7.2 }), undefined);
  } finally { setNationalWatershedIndex(null); }
});

test('관측소 고르기: 5km 안 같은 유역·기준수위 있는 곳을 가장 가까운 곳보다 먼저', { skip: !have && 'WAMIS 파일 없음' }, async () => {
  setNationalWatershedIndex(await WatershedIndex.open(dir));
  try {
    const rows = [
      { wlobscd: '2101690', obsnm: '포항시(형산교)', lat: '36-00-42', lon: '129-22-19', wrnwl: '5.3', almwl: '5.8', srswl: '6.75' },   // 다른 유역, 더 가까움
      { wlobscd: '2403620', obsnm: '포항시(문덕3교)', lat: '35-57-06', lon: '129-24-23', wrnwl: '2.8', almwl: '3.6', srswl: '4.52' },          // 같은 냉천 유역
    ];
    const pick = nearestRiverStation(rows, { lat: 35.99, lng: 129.4 });
    assert.equal(String(pick.row.wlobscd), '2403620');
  } finally { setNationalWatershedIndex(null); }
});

test('전국 색인이 없으면 예전처럼 가장 가까운 관측소, 거제 참고 유역만', () => {
  setNationalWatershedIndex(null);
  const rows = [{ wlobscd: '2101690', lat: '36-00-42', lon: '129-22-19' }, { wlobscd: '2403620', lat: '35-57-06', lon: '129-24-23' }];
  assert.equal(String(nearestRiverStation(rows, { lat: 35.99, lng: 129.4 }).row.wlobscd), '2101690');
});
