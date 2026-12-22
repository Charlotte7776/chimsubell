// 11-19 2단계 판단을 거제 2026-08 실제 재난문자 53건에 시간 순으로 재생한다(발표 근거용, 운영 미사용).
// 사용: npx tsx scripts/replay-alert-check-geoje.ts <sms_2026-08.json> <places.json>
// 이 위치의 강수·통제 자료는 당시 기록이 없어 '판단 보류'로 둔다 → 결과는 1차(문자) + 2km 장소 규칙만 보여 준다.
import fs from 'node:fs';
import { alertCheck } from '../src/domain/alertRelevance';
import { assessRisk } from '../src/domain/risk';
import type { OfficialMessage } from '../src/server/officialAlerts';

const [smsPath, placesPath] = process.argv.slice(2);
const sms = JSON.parse(fs.readFileSync(smsPath, 'utf8')) as { smsTrsmSn: string; category: string; sentAtKst: string; level: string; areas: string[]; message: string }[];
const places = JSON.parse(fs.readFileSync(placesPath, 'utf8')) as Record<string, { name: string; action: string; lat: number; lng: number }[]>;
const geoje = sms.filter(s => s.areas.some(a => a.includes('거제시') || a === '경상남도'));
const items: OfficialMessage[] = geoje.map(s => ({ id: s.smsTrsmSn, issuedAt: new Date(s.sentAtKst).toISOString(), text: s.message, regions: s.areas, step: s.level, kind: s.category,
  places: (places[s.smsTrsmSn] ?? []).map(p => ({ ...p, kind: '기타', quote: p.name })) as never }));
const points = { 고현동: { lat: 34.8806, lng: 128.6211 }, 옥포동: { lat: 34.8937, lng: 128.6901 }, 남부면: { lat: 34.7322, lng: 128.6101 } };
const unknown = assessRisk({ weather: { ok: false }, river: { ok: false }, traffic: { ok: false } });
const times = [...new Set(items.map(m => Date.parse(m.issuedAt)))].sort((a, b) => a - b);
for (const [name, pt] of Object.entries(points)) {
  console.log(`\n## ${name}`);
  let last = '';
  for (const t of [...times, Date.parse('2026-08-21T00:00:00+09:00')]) {
    const r = alertCheck(items.filter(m => Date.parse(m.issuedAt) <= t), unknown, pt, '경상남도 거제시', t + 1000);
    const s = r.state === 'none' ? '없음' : `${r.level} (문자 ${r.matches.length}건${r.matches.find(m => m.near) ? ', ' + r.matches.find(m => m.near)!.near!.name + ' ' + r.matches.find(m => m.near)!.near!.km + 'km' : ''})`;
    if (s !== last) { console.log(`${new Date(t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ')} ${s}`); last = s; }
  }
}
