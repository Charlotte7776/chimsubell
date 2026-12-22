// 11-23 도보 경로 검사 실호출 점검(PC). 키는 cdjs/work/.env의 TMAP_APP_KEY. 키는 출력하지 않는다.
import { readFileSync } from 'node:fs';
import { fetchWalkRoute } from '../src/server/walkRoute';
import { checkWalkRoute } from '../src/domain/walkRouteCheck';
const env = readFileSync(new URL('../../../.env', import.meta.url), 'utf8');
process.env.TMAP_APP_KEY = env.split(/\r?\n/).find(l => l.startsWith('TMAP_APP_KEY='))?.slice(13).trim();
const route = await fetchWalkRoute({ lat: 34.8806, lng: 128.6211 }, { lat: 34.8855, lng: 128.6282 });
const near = route.legs[Math.floor(route.legs.length / 2)].path[0];
const fake = { id: 't', name: '시험 통제', type: '통제', lat: near.lat, lng: near.lng, radius: 20 } as any;
for (const [label, hazards] of [['위험 없음', []], ['경로 위 통제 1건', [fake]]] as const) {
  const c = checkWalkRoute(route, { hazards: hazards as any, severeRain: false, hazardsFresh: true });
  console.log(label, '→', c.status, '|', c.title, '|', c.distanceM + 'm', c.minutes + '분', '| 구간', c.checkedLegs, '|', c.findings.map(f => f.text).join(' / '));
}
