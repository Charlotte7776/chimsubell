// 11-19 점수 근거 분석(발표 근거용, 운영 미사용).
// 1) 거제 2026-08 관측 재생: 구천댐 10분 강수 → 1시간 누적 → 보조지수 단계가 언제 올라갔나(통제 문자·수위와 비교)
// 2) 민감도: 가중치를 하나씩 ±10% 바꿨을 때 단계가 바뀌는 비율(격자 입력)
// 사용: npx tsx scripts/score-evidence.ts
import fs from 'node:fs';
import { assessRisk, RISK_POLICY, RAIN_DANGER_MM } from '../src/domain/risk';

const replay = JSON.parse(fs.readFileSync('public/data/geoje-replay.v1.json', 'utf8'));
const frames: { at: string; waterLevel: number | null; gucheonMm: number | null; yeonchoMm: number | null }[] = replay.events[0].frames;
const th = replay.thresholds as { attention: number; warning: number; alarm: number; severe: number };
const kst = (t: number) => new Date(t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ');

console.log('## 1. 거제 2026-08 관측 재생');
console.log('10분 강수 합계(구천댐):', frames.reduce((s, f) => s + (f.gucheonMm ?? 0), 0), 'mm (공식 8/15~19 누적 968.1mm)');
const firstAt: Record<string, string> = {};
const mark = (k: string, t: number) => { if (!firstAt[k]) firstAt[k] = kst(t); };
let maxH = 0, maxAt = '';
for (let i = 5; i < frames.length; i++) {
  const t = Date.parse(frames[i].at);
  const h = frames.slice(i - 5, i + 1).reduce((s, f) => s + (f.gucheonMm ?? 0), 0); // 직전 1시간
  const next = frames.slice(i + 1, i + 7).reduce((s, f) => s + (f.gucheonMm ?? 0), 0); // 다음 1시간(완전 예보 가정)
  if (h > maxH) { maxH = h; maxAt = kst(t); }
  const now = t, iso = new Date(t).toISOString();
  const rainOnly = assessRisk({ weather: { ok: true, observedAt: iso, currentRainfall: h }, river: { ok: false }, traffic: { ok: false } }, now);
  const withFc = assessRisk({ weather: { ok: true, observedAt: iso, currentRainfall: h, forecastAt: new Date(t + 3600000).toISOString(), expectedRainfall1h: next }, river: { ok: false }, traffic: { ok: false } }, now);
  const wl0 = frames[i].waterLevel;
  const status = wl0 === null ? undefined : wl0 >= th.severe ? '위험' : wl0 >= th.alarm ? '경계' : wl0 >= th.warning ? '주의' : wl0 >= th.attention ? '관심' : '안전';
  const withRiver = assessRisk({ weather: { ok: true, observedAt: iso, currentRainfall: h }, river: wl0 === null ? { ok: false } : { ok: true, observedAt: iso, waterLevel: wl0, status: status as never, thresholdAvailable: true, basinMatched: false, distanceKm: 1.2, stationName: '독봉교',
    standardWatershed: { basinId: '250302', basinName: '사등천', sourceUrl: 'https://map.wamis.go.kr:8445/', reason: 'replay' } }, traffic: { ok: false } }, now);
  for (const [name, r] of [['강수만', rainOnly], ['강수+다음1시간', withFc], ['강수+하천(표준유역 참고)', withRiver]] as const) {
    if (r.level === '경계' || r.level === '위험') mark(`${name} 경계 이상`, t);
    if (r.level === '위험') mark(`${name} 위험`, t);
  }
  const wl = frames[i].waterLevel;
  if (wl !== null) { if (wl >= th.attention) mark('독봉교 관심 수위', t); if (wl >= th.warning) mark('독봉교 주의 수위', t); if (wl >= th.alarm) mark('독봉교 경계 수위', t); if (wl >= th.severe) mark('독봉교 심각 수위', t); }
}
console.log('최대 1시간 강수(구천댐):', maxH, 'mm @', maxAt);
for (const [k, v] of Object.entries(firstAt)) console.log(`처음 도달 · ${k}: ${v}`);
console.log('참고 · 첫 통제 문자(고현천): 08-17 01:21, 독봉교 심각 문자: 08-17 01:05');

console.log('\n## 2. 민감도(가중치 ±10%)');
const base = { rain: 0.35, forecast: 0.25, river: 0.20, traffic: 0.20 };
const levelWith = (w: typeof base, rain: number, fc: number, riverStatus: '안전' | '주의' | '경계' | '위험', blocked: number, zones: number) => {
  // risk.ts 계산식을 가중치만 바꿔 재현(바닥값·판단 보류 규칙 동일).
  const now = Date.parse('2026-08-17T00:00:00Z'), iso = new Date(now).toISOString();
  const r = assessRisk({ weather: { ok: true, observedAt: iso, currentRainfall: rain, forecastAt: new Date(now + 3600000).toISOString(), expectedRainfall1h: fc },
    river: { ok: true, observedAt: iso, waterLevel: 1, status: riverStatus, thresholdAvailable: true, basinMatched: true, distanceKm: 1, stationName: 'x' },
    traffic: { ok: true, fetchedAt: iso, items: [...Array(zones)].map((_, k) => ({ id: 'z' + k, name: 'z', lat: 0, lng: 0, radius: 100, severity: k < blocked ? 'blocked' : 'caution', source: 'x' })) as never } }, now);
  const f = Object.fromEntries(r.factors.map(x => [x.id, x.score ?? 0])) as Record<keyof typeof base, number>;
  const sw = Object.values(w).reduce((a, b) => a + b, 0);
  let score = Math.round((f.rain * w.rain + f.forecast * w.forecast + f.river * w.river + f.traffic * w.traffic) / sw);
  let floor = 0;
  floor = Math.max(floor, rain >= RAIN_DANGER_MM ? 90 : rain >= 50 ? 75 : rain >= 30 ? 50 : 0, fc >= 80 ? 80 : fc >= 50 ? 65 : 0, riverStatus === '위험' ? 90 : riverStatus === '경계' ? 70 : 0, blocked ? 70 : 0);
  score = Math.max(score, floor);
  return score >= 85 ? '위험' : score >= 65 ? '경계' : score >= 30 ? '주의' : '낮음';
};
const grid: [number, number, '안전' | '주의' | '경계' | '위험', number, number][] = [];
for (let rain = 0; rain <= 100; rain += 5) for (let fc = 0; fc <= 100; fc += 5) for (const rs of ['안전', '주의', '경계', '위험'] as const) for (const [b, z] of [[0, 0], [0, 1], [1, 1]]) grid.push([rain, fc, rs, b, z]);
const baseLv = grid.map(g => levelWith(base, ...g));
let worst = 0;
for (const k of Object.keys(base) as (keyof typeof base)[]) for (const m of [0.9, 1.1]) {
  const w = { ...base, [k]: base[k] * m };
  const changed = grid.filter((g, i) => levelWith(w, ...g) !== baseLv[i]).length;
  const pct = 100 * changed / grid.length; worst = Math.max(worst, pct);
  console.log(`${k} ×${m}: 단계 바뀜 ${changed}/${grid.length} (${pct.toFixed(1)}%)`);
}
console.log(`최대 변화율 ${worst.toFixed(1)}% · 정책 버전 ${RISK_POLICY.version}`);
