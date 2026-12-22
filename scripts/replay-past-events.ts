// 11-23 과거 사건 재생: 기상청 ASOS 매시 강수(API허브)를 지금 위험 규칙(risk.ts)에 넣어,
// 사고 전에 '경계'·'위험'이 몇 시간 먼저 떴을지 본다. 침수 예상 구역(전국 색인)도 사건 지점에서 판정해 함께 비교.
// 가정: 다음 1시간 예보 = 실제 다음 1시간 강수(완전 예보) / 예보 없음 두 경우. 도로·하천 자료 없음(빈 목록).
// 사용: npx tsx scripts/replay-past-events.ts <asos_hourly_5cases.json> <replay-cases.v1.json> <flood-index.v1.bin>
import fs from 'node:fs';
import { assessRisk } from '../src/domain/risk';
import { FloodGridIndex } from '../src/server/floodGrid';

const [asosPath, casesPath, indexPath, awsPath] = process.argv.slice(2);
const asosRaw = JSON.parse(fs.readFileSync(asosPath, 'utf8')).data as Record<string, { stn: string; rows: { tm: string; rn: number }[] }>;
// 가장 가까운 AWS(관측값 80% 이상) 자료가 있으면 그것을 쓴다(사건 지점 강수에 더 가깝다). 없으면 ASOS.
const aws = awsPath ? JSON.parse(fs.readFileSync(awsPath, 'utf8')) as Record<string, { stations: { stn: string; km: number }[]; series: Record<string, { tm: string; rn: number | null }[]> }> : {};
const asos: Record<string, { stn: string; km?: number; rows: { tm: string; rn: number }[] }> = {};
for (const [id, v] of Object.entries(asosRaw)) {
  const a = aws[id]; const pick = a?.stations.find(s => { const r = a.series[s.stn]; return r.filter(x => x.rn !== null && x.rn > -50).length >= r.length * 0.8; });
  asos[id] = pick ? { stn: `AWS ${pick.stn}`, km: pick.km, rows: a.series[pick.stn].map(x => ({ tm: x.tm, rn: x.rn !== null && x.rn > -50 ? x.rn : -1 })) } : { ...v, stn: `ASOS ${v.stn}` };
}
const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8')).events as Array<{ id: string; title: string; region: { lat: number; lng: number }; onset: { at: string; label: string }; timeline: { at: string; kind: string; level?: string; text: string }[] }>;
const grid = await FloodGridIndex.open(indexPath);
const STN: Record<string, string> = { '131': '청주', '159': '부산', '108': '서울(송월동)', '138': '포항' };
const kstMs = (tm: string) => Date.parse(`${tm.slice(0, 4)}-${tm.slice(4, 6)}-${tm.slice(6, 8)}T${tm.slice(8, 10)}:${tm.slice(10, 12)}:00+09:00`);
const fmt = (t: number) => new Date(t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ');
const lead = (t: number | undefined, onset: number) => t === undefined ? '도달 안 함' : t > onset ? `${fmt(t)} (사고 ${((t - onset) / 3600000).toFixed(1)}시간 뒤)` : `${fmt(t)} (사고 ${((onset - t) / 3600000).toFixed(1)}시간 전)`;

const lines: string[] = [];
for (const c of cases) {
  const series = asos[c.id]; if (!series) continue;
  const onset = Date.parse(c.onset.at);
  // 침수 예상 구역: 사건 지점 및 반경 300m 안(좌표가 근사라)
  const at = grid.lookup(c.region.lat, c.region.lng);
  let near: string | null = null; for (let dy = -300; dy <= 300 && !near; dy += 50) for (let dx = -300; dx <= 300 && !near; dx += 50) { const r = grid.lookup(c.region.lat + dy / 111000, c.region.lng + dx / 90000); if (r.inZone) near = `${r.depthLabel} · ${r.kinds?.join('·')}`; }
  const flood = at.inZone ? at : near ? { ...at, inZone: true, minDepthM: 0 } : at;
  const rows = series.rows.filter(r => r.rn >= 0);
  const first: Record<string, number | undefined> = {};
  const mark = (k: string, t: number) => { if (first[k] === undefined) first[k] = t; };
  let peak = { rn: 0, tm: '' };
  rows.forEach((r, i) => {
    const t = kstMs(r.tm), iso = new Date(t).toISOString(), next = rows[i + 1]?.rn;
    if (r.rn > peak.rn) peak = { rn: r.rn, tm: r.tm };
    const traffic = { ok: true, fetchedAt: iso, items: [] };
    const withFc = { ok: true, observedAt: iso, currentRainfall: r.rn, ...(next !== undefined ? { forecastAt: new Date(t + 3600000).toISOString(), expectedRainfall1h: next } : {}) };
    const noFc = { ok: true, observedAt: iso, currentRainfall: r.rn };
    const variants: Array<[string, ReturnType<typeof assessRisk>]> = [
      ['강수만', assessRisk({ weather: noFc, river: { ok: false }, traffic }, t)],
      ['강수+예보', assessRisk({ weather: withFc, river: { ok: false }, traffic }, t)],
      ['강수+예보+침수예상구역', assessRisk({ weather: withFc, river: { ok: false }, traffic, flood }, t)],
    ];
    for (const [k, v] of variants) { if (v.level === '경계' || v.level === '위험') mark(`${k} 경계`, t); if (v.level === '위험') mark(`${k} 위험`, t); }
  });
  const warning = c.timeline.find(e => e.kind === 'warning');
  lines.push(`### ${c.title}`);
  lines.push(`- 사고: ${fmt(onset)} ${c.onset.label} · 관측소 ${series.stn}${series.km !== undefined ? ` (사건 지점에서 ${series.km}km)` : ` ${STN[series.stn.replace('ASOS ', '')] ?? ''}`} · 최대 1시간 강수 ${peak.rn}mm (${fmt(kstMs(peak.tm))})`);
  if (warning) lines.push(`- 공식 특보: ${fmt(Date.parse(warning.at))} ${warning.level ?? ''} ${warning.text.slice(0, 30)}`);
  lines.push(`- 침수 예상 구역(사건 지점): ${at.inZone ? `안 · ${at.depthLabel} · ${at.kinds?.join('·')}` : near ? `지점은 밖, 300m 안에 구역(${near})` : '밖(300m 안에도 없음)'}`);
  for (const k of ['강수만', '강수+예보', '강수+예보+침수예상구역']) lines.push(`- ${k}: 경계 ${lead(first[`${k} 경계`], onset)} · 위험 ${lead(first[`${k} 위험`], onset)}`);
  lines.push('');
}
console.log(lines.join('\n'));
