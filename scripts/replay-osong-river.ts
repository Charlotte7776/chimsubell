// 11-23 오송 2023: 미호강교 실측 수위(1시간) + 청주 강수를 지금 규칙(risk.ts)에 넣어, 전국 표준유역 연결 후 경계·위험 시각을 본다.
// 기준수위는 지금 표준 API 값(관심 5 · 주의 7 · 경계 8 · 심각 9.38m). 2023년 당시 값과 다를 수 있다.
// 사용: npx tsx scripts/replay-osong-river.ts <river_hourly_cases.json> <aws_hourly_5cases.json> <WAMIS 폴더>
import fs from 'node:fs';
import { assessRisk } from '../src/domain/risk';
import { verifyThresholds } from '../src/domain/riverVerification';
import { WatershedIndex } from '../src/server/watershedIndex';
import { setNationalWatershedIndex, standardWatershedMatch } from '../src/server/standardWatersheds';

const [riverPath, awsPath, wamis] = process.argv.slice(2);
setNationalWatershedIndex(await WatershedIndex.open(wamis));
const site = { lat: 36.62, lng: 127.34 }, station = { stationCode: '3011665', coordinates: { lat: 36.62306, lng: 127.35056 }, distanceKm: 1.0 };
const ws = standardWatershedMatch(site, station);
console.log('표준유역 연결:', ws ? `${ws.basinId} ${ws.basinName}` : '없음');
const river = JSON.parse(fs.readFileSync(riverPath, 'utf8'))['osong-2023'].rows as { t: string; wl: string }[];
const aws = JSON.parse(fs.readFileSync(awsPath, 'utf8'))['osong-2023']; const rain = new Map((aws.series['181'] as { tm: string; rn: number | null }[]).map(r => [r.tm.slice(0, 10), r.rn ?? 0]));
const th = { attwl: 5, wrnwl: 7, almwl: 8, srswl: 9.38 };
const onset = Date.parse('2023-07-15T08:27:00+09:00');
const ms = (t: string) => Date.parse(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:00:00+09:00`);
const first: Record<string, number> = {};
for (const r of river.sort((a, b) => a.t.localeCompare(b.t))) {
  const t = ms(r.t), iso = new Date(t).toISOString(), wl = Number(r.wl); if (!Number.isFinite(wl)) continue;
  const v = verifyThresholds(th, wl);
  const rv = { ok: true, observedAt: iso, waterLevel: wl, ...v, thresholdAvailable: true, basinMatched: false, distanceKm: 1.0, stationName: '청주시(미호강교)', ...(ws ? { standardWatershed: ws } : {}) } as never;
  const weather = { ok: true, observedAt: iso, currentRainfall: rain.get(r.t.slice(0, 10)) ?? 0 };
  const res = assessRisk({ weather, river: rv, traffic: { ok: true, fetchedAt: iso, items: [] } }, t);
  const tag = `${r.t.slice(6, 8)}일 ${r.t.slice(8, 10)}시 수위 ${wl}m(${(v as any).status}) 비 ${weather.currentRainfall}mm → ${res.level}`;
  if ((res.level === '경계' || res.level === '위험') && !first.경계) { first.경계 = t; console.log('처음 경계:', tag); }
  if (res.level === '위험' && !first.위험) { first.위험 = t; console.log('처음 위험:', tag); }
}
for (const k of ['경계', '위험']) if (first[k]) console.log(`${k}: 사고(08:27) ${((onset - first[k]) / 3600000).toFixed(1)}시간 전`);
