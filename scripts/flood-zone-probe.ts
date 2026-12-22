// 11-23 홍수위험지도 판정 확인용: 거제 몇 곳이 100년 빈도 침수 예상 구역인지 찍어 본다.
// 사용: npx tsx scripts/flood-zone-probe.ts <SHP 폴더>
import { FloodZoneIndex, toEpsg5186 } from '../src/server/floodZones';
const dir = process.argv[2];
const idx = await new FloodZoneIndex().load(dir);
console.log('layers', idx.loaded);
// 좌표 변환 확인: 공개 변환 예(EPSG:5186) 127E 38N → (200000, 600000)
console.log('origin', toEpsg5186(38, 127).map(v => v.toFixed(3)));
const points: Array<[string, number, number]> = [
  ['거제 기본 조회 위치(고현)', 34.8806, 128.6211],
  ['독봉교 관측소', 34.87722, 128.63333],
  ['고현천 하류 고현동', 34.8885, 128.6217],
  ['장평 교차로 부근', 34.8925, 128.6060],
  ['거제시청', 34.8806, 128.6211],
  ['옥포', 34.893, 128.69],
  ['계룡산(산지)', 34.866, 128.616],
  ['서울시청(자료 밖)', 37.5663, 126.9779],
];
for (const [name, lat, lng] of points) console.log(name, JSON.stringify(idx.lookup(lat, lng)));
