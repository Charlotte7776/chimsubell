import test from 'node:test';
import assert from 'node:assert/strict';
import { nonWeatherClosure } from '../src/domain/risk';
import { alertFeedView, alertFloodInfo, alertFloodTag, floodAlertsOnly } from '../src/domain/officialAlertFeed';
import { AlertPlaceStore, cleanAiFlood } from '../src/server/alertPlaces';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 11-24 실제 운영 자료(구로구): 공사·집회 통제가 '차단'으로 잡혀 비 0인데 경계 70이 됐던 사례.
const guro = [
  { type: '통제', name: '경인로', description: '[공사] 경인로 영등포고가차도 에서 영등포고가차도 방향 1차로 도로공사 [공사/통제] 영등포로터리 구조개선공사 부분통제 서울청' },
  { type: '지하차도', name: '국회대로', description: '[공사] 국회대로 목동9137 양방향 전체차로 지하 시설 작업 경인1지하차도 폐쇄 지하차도 전면통제' },
  { type: '통제', name: '국회대로', description: '[통제] 국회대로 국회의사당앞교차로 2,3,4차로 행사 [무대설치/통제] 하위3개차로 통제중 서울청' },
];

test('공사·행사·집회 통제는 침수 점수에서 뺀다', () => {
  for (const z of guro) assert.equal(nonWeatherClosure(z), true, z.description);
});

test('침수·호우·토사 통제는 계속 침수 근거로 쓴다(공사 말이 섞여도)', () => {
  assert.equal(nonWeatherClosure({ type: '침수', name: '고현천 하상도로', description: '하상도로 침수로 통제' }), false);
  assert.equal(nonWeatherClosure({ type: '통제', name: '동부간선', description: '[통제] 집중호우로 하천 수위 상승 동부간선도로 전면통제' }), false);
  assert.equal(nonWeatherClosure({ type: '통제', name: '국도', description: '[공사] 토사 유출 복구 공사로 통제' }), false);
  assert.equal(nonWeatherClosure({ type: '지하차도', name: '궁평2', description: '지하차도 진입 통제' }), false);
});

const ice = { id: 'ice', issuedAt: new Date().toISOString(), text: '전일 내린 눈/비와 기온 하강으로 도로살얼음 발생이 우려되오니, 출근길 대중교통 이용, 차량운행 자제 바랍니다. [국토교통부]', regions: ['서울특별시 구로구'], step: '안전안내', kind: '기타' };
const rain = { id: 'rain', issuedAt: new Date().toISOString(), text: '호우경보 발효 중. 하천변·지하차도 접근 금지, 저지대 주민은 대피 준비 바랍니다.', regions: ['서울특별시 구로구'], step: '긴급재난', kind: '호우' };

test('재난문자는 침수 관련/무관을 구분한다', () => {
  assert.equal(alertFloodTag(ice), 'other');
  assert.equal(alertFloodTag(rain), 'flood');
  assert.deepEqual(floodAlertsOnly([ice, rain]).map(m => m.id), ['rain']);
});

test('AI 판단: 규칙이 놓친 침수 문자는 올리고, 규칙의 침수 판단은 내리지 않는다', () => {
  const missed = { kind: '기타', text: '오늘 밤 시간당 50mm 비. 강변 산책로 이용을 삼가 주세요', aiFlood: { related: true, reason: '강한 비·강변' } };
  assert.equal(alertFloodTag({ kind: missed.kind, text: missed.text }), 'other');
  assert.deepEqual(alertFloodInfo(missed), { tag: 'flood', by: 'ai', safety: true, aiReason: '강한 비·강변', aiDisagree: true });
  // 실제 오판 사례: 공습 '대피' 경보. '대피'는 약한 말 → 표시·안전 기능 모두 AI(무관)를 따른다(11-24 Codex 점검: 웹·앱 판정 통일).
  const air = { kind: '기타', text: '07:52 러시아 항공기 영공침범, 울릉군지역 경계경보, 지하시설 또는 건물 내로 대피.', aiFlood: { related: false, reason: '항공기 영공침범 경계경보' } };
  const d = alertFloodInfo(air);
  assert.equal(d.tag, 'other'); assert.equal(d.safety, false); assert.equal(d.aiDisagree, true);
  assert.equal(floodAlertsOnly([air]).length, 0);
  // 침수·범람 같은 확실한 말이 있으면 AI가 '무관'이라 해도 안전 기능은 켠다.
  const strong = { kind: '기타', text: '고현천 범람으로 하상도로 침수, 진입 금지', aiFlood: { related: false, reason: '오판' } };
  assert.equal(alertFloodInfo(strong).safety, true);
  assert.equal(alertFloodInfo({ ...ice, aiFlood: { related: false, reason: '도로 살얼음 안내' } }).tag, 'other');
  assert.deepEqual(cleanAiFlood({ flood: '침수 관련', flood_reason: '호우경보' }), { related: true, reason: '호우경보' });
  assert.equal(cleanAiFlood({ flood: '모름' }), null);
});

test('AI 해석 대상: 장소 핵심어가 없는 문자(도로살얼음)도 침수 판단을 위해 처리한다', async () => {
  const seen: string[] = [];
  const store = new AlertPlaceStore(join(tmpdir(), `rp-alert-${Date.now()}.json`), async () => [], async (t) => { seen.push(t); return { places: [], easy: null, flood: { related: false, reason: '살얼음' } }; });
  store.schedule([ice]);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(seen.length, 1);
  assert.deepEqual(store.attach([ice])[0].aiFlood, { related: false, reason: '살얼음' });
});

test('AI 무관 판정: 시민 1차 경보·사건 접수도 지도와 같은 예외(확실한 침수 말은 유지)', async () => {
  const { aiDismissed } = await import('../src/domain/alertRelevance');
  assert.equal(aiDismissed({ kind: '기타', text: '고현천 범람으로 하상도로 침수, 진입 금지', aiFlood: { related: false } }), false);
  assert.equal(aiDismissed({ kind: '기타', text: '07:52 영공침범 경계경보, 지하시설로 대피', aiFlood: { related: false } }), true);
  assert.equal(aiDismissed({ kind: '기타', text: '호우경보 발효', aiFlood: { related: true } }), false);
});

test('도로살얼음 문자만 있으면 제목에 "침수 관련 없음"', () => {
  const v = alertFeedView({ result: { state: 'received', fetchedAt: new Date().toISOString(), items: [ice], message: '' } as any, regionName: '서울특별시 구로구' });
  assert.match(v.title, /1건 · 침수 관련 없음/);
  assert.equal(v.floodCount, 0);
  const both = alertFeedView({ result: { state: 'received', fetchedAt: new Date().toISOString(), items: [ice, rain], message: '' } as any, regionName: '서울특별시 구로구' });
  assert.match(both.title, /2건 · 침수 관련 1건/);
});
