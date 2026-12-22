// 11-23 표준유역 판정 점검: 사건 지점과 근처 수위관측소가 같은 표준유역·중권역인지, 침수 예상 구역 종류와 함께.
// 사용: npx tsx scripts/watershed-probe.ts <WAMIS 폴더> <flood-index.v1.bin> <hrfco_stations.json>
import fs from 'node:fs';
import { WatershedIndex } from '../src/server/watershedIndex';
import { FloodGridIndex } from '../src/server/floodGrid';
import { riverCoordinate } from '../src/domain/riverVerification';
import { distanceMeters } from '../src/domain/routing';
const [wdir, bin, stPath] = process.argv.slice(2);
const ws = await WatershedIndex.open(wdir), grid = await FloodGridIndex.open(bin);
const stations = (JSON.parse(fs.readFileSync(stPath, 'utf8')) as any[]).map(s => ({ ...s, la: riverCoordinate(s.lat), lo: riverCoordinate(s.lon) })).filter(s => s.la && s.lo);
console.log('표준유역', ws.size, '관측소', stations.length);
const sites: Array<[string, number, number]> = [['오송 궁평2지하차도', 36.62, 127.34], ['거제 기본(고현)', 34.8806, 128.6211], ['포항 인덕동', 35.99, 129.4], ['서울 신림', 37.487, 126.928], ['부산 초량', 35.118, 129.04]];
for (const [n, lat, lng] of sites) {
  const b = ws.lookup(lat, lng), f = grid.lookup(lat, lng);
  console.log(`\n${n}: 유역 ${b?.basinId} ${b?.basinName} · 침수 예상 구역 ${f.inZone ? `${f.depthLabel} ${f.kinds?.join('·')}` : '밖'}`);
  const near = stations.map(s => ({ s, km: distanceMeters({ lat, lng }, { lat: s.la!, lng: s.lo! }) / 1000 })).filter(x => x.km <= 10).sort((a, b) => a.km - b.km).slice(0, 5);
  for (const { s, km } of near) { const sb = ws.lookup(s.la!, s.lo!); console.log(`  ${s.code} ${s.name} ${km.toFixed(1)}km · 유역 ${sb?.basinId} ${sb?.basinName} · ${sb?.basinId === b?.basinId ? '같은 유역' : sb?.midBasinId === b?.midBasinId ? '같은 중권역' : '다른 중권역'} · 기준수위 ${s.wrn?.trim() ? '있음' : '없음'}`); }
}
