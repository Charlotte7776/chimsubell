// 11-23 칸 색인이 원본 SHP 판정과 얼마나 같은지(경계 칸 오차) 확인.
// 사용: npx tsx scripts/flood-index-agreement.ts <색인.bin> <SHP 폴더> <남> <북> <서> <동> [간격도]
import { FloodZoneIndex } from '../src/server/floodZones';
import { FloodGridIndex } from '../src/server/floodGrid';
const [bin, dir, s, n, w, e, stepArg] = process.argv.slice(2);
const grid = await FloodGridIndex.open(bin); const exact = await new FloodZoneIndex().load(dir);
const step = Number(stepArg ?? 0.0003);
let total = 0, sameZone = 0, sameDepth = 0, exactIn = 0, gridIn = 0;
for (let lat = Number(s); lat <= Number(n); lat += step) for (let lng = Number(w); lng <= Number(e); lng += step * 1.2) {
  const a = exact.lookup(lat, lng), b = grid.lookup(lat, lng); total++;
  if (a.inZone) exactIn++; if (b.inZone) gridIn++;
  if (a.inZone === b.inZone) { sameZone++; if (a.depthCode === b.depthCode) sameDepth++; }
}
console.log(`점 ${total}개 · 구역 판정 일치 ${(sameZone / total * 100).toFixed(2)}% · 깊이까지 일치 ${(sameDepth / total * 100).toFixed(2)}% · 구역 안(원본 ${exactIn}, 색인 ${gridIn})`);
