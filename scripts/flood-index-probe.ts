// 11-23 전국 칸 색인 점검: 몇몇 지점(좌표는 근사)에서 판정을 찍어 본다. 사용: npx tsx scripts/flood-index-probe.ts <색인.bin>
import { FloodGridIndex } from '../src/server/floodGrid';
const g = await FloodGridIndex.open(process.argv[2]);
const pts: Array<[string, number, number]> = [
  ['거제 기본 조회 위치(고현)', 34.8806, 128.6211], ['거제 고현동 구역 예시', 34.888, 128.6247],
  ['서울 강남역 부근', 37.4979, 127.0276], ['서울 대치동 부근', 37.4946, 127.0626], ['서울 신림동 부근', 37.4842, 126.9297],
  ['부산 온천천 부근', 35.2051, 129.0836], ['청주 오송 미호강 부근', 36.6066, 127.3323], ['포항 냉천 부근', 35.9947, 129.4223],
  ['서울 남산(산지)', 37.5512, 126.9882],
];
for (const [n, lat, lng] of pts) { const r = g.lookup(lat, lng); console.log(n.padEnd(18), r.inZone ? `구역 안 · ${r.depthLabel} · ${r.kinds?.join('·')}` : r.covered ? '구역 밖' : '자료 범위 밖'); }
// 반경 100m 안에 구역이 있는지도(근사 좌표라 바로 옆일 수 있음)
for (const [n, lat, lng] of pts) { let near = ''; for (let dy = -100; dy <= 100 && !near; dy += 20) for (let dx = -100; dx <= 100 && !near; dx += 20) { const r = g.lookup(lat + dy / 111000, lng + dx / 90000); if (r.inZone) near = `${r.depthLabel} · ${r.kinds?.join('·')}`; } console.log('100m 안', n.padEnd(18), near || '없음'); }
