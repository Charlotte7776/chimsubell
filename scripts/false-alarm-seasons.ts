// 11-23 헛경보 점검: 여름 한 철(6/1~9/30) ASOS 매시 강수를 지금 규칙(risk.ts)에 넣어 '경계'·'위험'이 몇 번 떴는지 센다.
// 가정: 예보 = 실제 다음 1시간(완전 예보) / 예보 없음. 도로 빈 목록, 하천 없음. 침수 예상 구역 켬/끔.
// RN이 음수(-9)는 강수 없음으로 본다. 사용: npx tsx scripts/false-alarm-seasons.ts <asos_hourly_seasons.json>
import fs from 'node:fs';
import { assessRisk } from '../src/domain/risk';
import type { LiveFloodZone } from '../src/types';

const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as Record<string, { stn: string; rows: [string, number][] }>;
const NAME: Record<string, string> = { 'seoul-2022': '2022 서울(ASOS 108 송월동)', 'pohang-2022': '2022 포항(ASOS 138)', 'cheongju-2023': '2023 청주(ASOS 131)', 'busan-2020': '2020 부산(ASOS 159)', 'geoje-2026': '2026 거제(ASOS 294)' };
// 그 철의 알려진 사고일(replay-cases.v1.json, 거제는 앱 시연 사건)
const EVENT: Record<string, string[]> = { 'seoul-2022': ['2022-08-08'], 'pohang-2022': ['2022-09-06'], 'cheongju-2023': ['2023-07-15'], 'busan-2020': ['2020-07-23'], 'geoje-2026': ['2026-08-16', '2026-08-17'] };
const ms = (tm: string) => Date.parse(`${tm.slice(0, 4)}-${tm.slice(4, 6)}-${tm.slice(6, 8)}T${tm.slice(8, 10)}:00:00+09:00`);
const day = (t: number) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const zone: LiveFloodZone = { ok: true, covered: true, inZone: true, minDepthM: 0, frequency: 100 };

const table: string[] = ['| 철 | 비 온 시간 | 조건 | 경계 이상 시간 | 경계 뜬 날 | 경계 묶음(연속) | 위험 시간 | 위험 뜬 날 | 사고일에 경계 |', '|---|---|---|---|---|---|---|---|---|'];
const summary: Record<string, unknown> = {};
for (const [id, s] of Object.entries(data)) {
  const rows = s.rows.map(([tm, rn]) => ({ t: ms(tm), rn: rn >= 0 ? rn : 0 })).sort((a, b) => a.t - b.t);
  const rainy = rows.filter(r => r.rn > 0).length; const days = new Set(rows.map(r => day(r.t))).size;
  for (const [label, useFc, useZone] of [['예보 없음', false, false], ['완전 예보', true, false], ['완전 예보+침수 예상 구역 안', true, true]] as const) {
    let warnH = 0, dangerH = 0, episodes = 0, prev = false; const warnDays = new Set<string>(), dangerDays = new Set<string>();
    rows.forEach((r, i) => {
      const iso = new Date(r.t).toISOString(), next = rows[i + 1];
      const weather = { ok: true, observedAt: iso, currentRainfall: r.rn, ...(useFc && next ? { forecastAt: new Date(r.t + 3600000).toISOString(), expectedRainfall1h: next.rn } : {}) };
      const lv = assessRisk({ weather, river: { ok: false }, traffic: { ok: true, fetchedAt: iso, items: [] }, ...(useZone ? { flood: zone } : {}) }, r.t).level;
      const warn = lv === '경계' || lv === '위험';
      if (warn) { warnH++; warnDays.add(day(r.t)); if (!prev) episodes++; }
      if (lv === '위험') { dangerH++; dangerDays.add(day(r.t)); }
      prev = warn;
    });
    const evHit = EVENT[id].filter(d => warnDays.has(d)).length;
    table.push(`| ${NAME[id]} | ${rainy}시간 / ${days}일 | ${label} | ${warnH}시간 | ${warnDays.size}일 | ${episodes}번 | ${dangerH}시간 | ${dangerDays.size}일 | ${evHit}/${EVENT[id].length} |`);
    summary[`${id}|${label}`] = { warnH, warnDays: [...warnDays].sort(), episodes, dangerH, dangerDays: [...dangerDays].sort() };
  }
}
console.log(table.join('\n'));
console.log('\n경계 뜬 날 목록(완전 예보, 구역 끔):');
for (const id of Object.keys(data)) console.log(`- ${NAME[id]}: ${(summary[`${id}|완전 예보`] as { warnDays: string[] }).warnDays.join(', ') || '없음'}`);
console.log('\n경계 뜬 날 목록(완전 예보 + 구역 안):');
for (const id of Object.keys(data)) console.log(`- ${NAME[id]}: ${(summary[`${id}|완전 예보+침수 예상 구역 안`] as { warnDays: string[] }).warnDays.join(', ') || '없음'}`);
