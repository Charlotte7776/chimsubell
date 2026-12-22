// 11-23 홍수위험지도 침수 예상 구역 규칙을 거제 2026-08 관측에 다시 돌려 본다(발표 근거용, 운영 미사용).
// 1) 거제 시가지(고현·장평·수양) 격자에서 100년 빈도 침수 예상 구역 비율
// 2) 구천댐 10분 강수 → 1시간 누적으로, 구역 안 주민의 '경계' 시각이 얼마나 당겨지는지
// 사용: npx tsx scripts/replay-flood-zone-geoje.ts <SHP 폴더>
import fs from 'node:fs';
import { FloodZoneIndex } from '../src/server/floodZones';
import { FloodGridIndex } from '../src/server/floodGrid';
import { assessRisk } from '../src/domain/risk';

// 11-23 기준 변경(깊이 무관) 반영: .bin(전국 색인)도 받는다. 예시 지점은 구역 안 아무 곳(깊이 무관).
const idx = process.argv[2].endsWith('.bin') ? await FloodGridIndex.open(process.argv[2]) : await new FloodZoneIndex().load(process.argv[2]);
const kst = (t: number) => new Date(t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ');

console.log('## 1. 거제 시가지 격자(약 100m 간격) 침수 예상 구역');
const box = { s: 34.870, n: 34.905, w: 128.595, e: 128.640 }; // 고현·장평·수양 일대
const counts: Record<string, number> = {}; let total = 0; const deep: Array<[number, number, string]> = [];
for (let lat = box.s; lat <= box.n; lat += 0.0009) for (let lng = box.w; lng <= box.e; lng += 0.0011) {
  total++; const h = idx.lookup(lat, lng); const k = h.inZone ? h.depthLabel! : '구역 밖'; counts[k] = (counts[k] ?? 0) + 1;
  if (h.inZone && deep.length < 400) deep.push([lat, lng, h.depthLabel!]);
}
for (const [k, v] of Object.entries(counts).sort()) console.log(`  ${k}: ${v}칸 (${(v / total * 100).toFixed(1)}%)`);
const sample = deep[Math.floor(deep.length / 2)];
console.log('  구역 안 예시 지점:', sample ? `${sample[0].toFixed(5)}, ${sample[1].toFixed(5)} (${sample[2]})` : '없음');

console.log('\n## 2. 거제 2026-08 관측 재생(구천댐 10분 강수 → 1시간 누적, 다음 1시간은 실제값을 예보로 가정)');
const replay = JSON.parse(fs.readFileSync('public/data/geoje-replay.v1.json', 'utf8'));
const frames: { at: string; gucheonMm: number | null }[] = replay.events[0].frames;
const zone = sample ? idx.lookup(sample[0], sample[1]) : undefined;
const first: Record<string, string> = {};
const mark = (k: string, t: number) => { if (!first[k]) first[k] = kst(t); };
for (let i = 5; i < frames.length; i++) {
  const t = Date.parse(frames[i].at), iso = new Date(t).toISOString();
  const h = frames.slice(i - 5, i + 1).reduce((s, f) => s + (f.gucheonMm ?? 0), 0);
  const traffic = { ok: true, fetchedAt: iso, items: [] };
  const next = frames.slice(i + 1, i + 7).reduce((s, f) => s + (f.gucheonMm ?? 0), 0); // 다음 1시간(완전 예보 가정, score-evidence.ts와 같음)
  const w = { ok: true, observedAt: iso, currentRainfall: h, forecastAt: new Date(t + 3600000).toISOString(), expectedRainfall1h: next };
  const base = assessRisk({ weather: w, river: { ok: false }, traffic }, t);
  const withZone = assessRisk({ weather: w, river: { ok: false }, traffic, flood: zone }, t);
  for (const [name, r] of [['구역 밖 주민', base], ['구역 안 주민', withZone]] as const) {
    if (r.level === '주의' || r.level === '경계' || r.level === '위험') mark(`${name} 주의 이상`, t);
    if (r.level === '경계' || r.level === '위험') mark(`${name} 경계 이상`, t);
    if (r.level === '위험') mark(`${name} 위험`, t);
  }
}
for (const [k, v] of Object.entries(first)) console.log(`  처음 도달 · ${k}: ${v}`);
console.log('  참고 · 독봉교 심각 문자 08-17 01:05, 첫 통제 문자(고현천) 08-17 01:21');
