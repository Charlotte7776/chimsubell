// 12-07 Codex(gpt-6.2-astra, xhigh) 읽기 전용 점검에서 확인된 문제 고침. 자료는 모두 시험용 합성 값.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findDetour, walkDetourInfo, walkScore } from '../src/domain/detour';

const src = (p: string) => readFileSync(resolve(p), 'utf8');
const walk = (status: 'checked' | 'caution' | 'unverified' | 'blocked', stairs = false) => ({ status, title: '시험', distanceM: 900, minutes: 13, checkedLegs: 3, findings: stairs ? [{ kind: 'stairs', level: 'caution', text: '계단 구간' }] : [], limits: [] }) as any;

test('계단 제외: 같은 상태면 계단 없는 우회 후보를 고른다', async () => {
  assert.ok(walkScore({ ...walk('caution', true), stairFree: true }) > walkScore({ ...walk('caution'), stairFree: true }));
  assert.equal(walkScore({ ...walk('caution', true), stairFree: false }), walkScore(walk('caution')), '계단 제외가 아니면 계단은 점수에 안 넣음');
  const routes = [walk('caution', true), walk('caution'), walk('caution', true)];
  let i = 0;
  const found = await findDetour({ origin: { lat: 34.88, lng: 128.62 }, destination: { lat: 34.89, lng: 128.63 }, blockers: [{ at: { lat: 34.885, lng: 128.625 }, radiusM: 40, label: '시험 통제' }],
    fetch: async () => routes[i++], check: r => r, passes: c => c.status !== 'blocked', score: c => walkScore({ ...c, stairFree: true }) });
  assert.equal(found?.check.findings.length, 0, '두 번째(계단 없음) 후보');
});

test('도보 우회 안내는 15개에서 자르지 않는다', () => {
  const turns = Array.from({ length: 22 }, (_, k) => ({ description: `안내 ${k + 1}` }));
  const info = walkDetourInfo(walk('blocked'), { via: [], route: { turns } as any, check: walk('checked'), tried: 1 });
  assert.equal(info.turns.length, 22); assert.equal(info.turns.at(-1), '안내 22');
});

test('자동차 우회: 공식 지하차도 목록 대조까지 통과한 후보에서만 멈추고, 대조는 한 번만', () => {
  const s = src('server.ts');
  assert.match(s, /check:extra=>inspectRouteInventory\(selectRoute\(\[\.\.\.unique,\.\.\.extra\],allHazards,options\),inventory,severeRain\)/);
  assert.match(s, /passes:r=>r\.candidates\.some\(c=>c\.id\.startsWith\('DETOUR'\)&&c\.path\.length>1&&\(c\.status==='candidate'\|\|c\.status==='unverified'\)\)/, '보류만 나와도 받아서 보류 안내(막힘으로 잘못 말하지 않게)');
  assert.match(s, /if\(!inspected\) result=inspectRouteInventory/);
  assert.match(s, /score: c => walkScore\(\{ \.\.\.c, stairFree \}\)/);
});

test('화면 제한 시간이 서버 최대 우회 탐색 시간보다 길다', () => {
  const a = src('src/services/api.ts');
  assert.match(a, /\/api\/walk-route\?\$\{query\}`, 70000\)/);
  assert.match(a, /\/api\/directions\?\$\{query\}`,130000\)/);
});

test('담당자 단계: 관제 현재 위험 수준·시민 위험 알림도 같은 displayLevel, AI 비교는 규칙 단계 그대로', () => {
  const d = src('src/Dashboard.tsx');
  assert.match(d, /const finalLevel = displayLevel\(ruleFinal, operatorOverride\)/);
  assert.match(d, /operatorRaised\?`담당자 확인 · 규칙/);
  assert.match(d, /situationFacts\(\{region:alertFeed\.regionName\?\?'조회 지역',synthetic,risk,/, 'AI 입력은 규칙 판단(risk)');
  assert.match(src('src/components/DangerAlarm.tsx'), /displayLevel\(ruleLevel,operator\)/);
  assert.match(src('src/components/DangerAlarm.tsx'), /dangerAlarmMessage\(\{address:mockData\.userLocation\.address,synthetic,operator:byOperator\}\)/);
});

test('AI 입력 재난문자: 화면 5건 목록이 아니라 신선도 확인된 전체(allItems)에서 침수 문자', () => {
  assert.match(src('src/Dashboard.tsx'), /alerts:floodAlertsOnly\(alertFeed\.allItems\?\?\[\]\)/);
});

test('관제에 없는 시연(과거 사건·GPS 거부 등)을 주소로 열면 멈추지 않고 실데이터 화면으로', () => {
  const d = src('src/Dashboard.tsx');
  assert.match(d, /const controlCase=!!realCaseMoment\(demoState\)/);
  assert.match(d, /if\(synthetic&&trainingStep===null&&!controlCase\)changeScenario\('평상시'\)/);
  assert.match(d, /return controlCase\?<ControlDemo/);
});

test('도보 우회가 확인 못 함이면 "위험 구간을 피해"라고 하지 않는다', () => {
  assert.match(src('src/components/WalkRouteCheck.tsx'), /r\.status === 'unverified' \? '↪ 막힌 구간을 피한 길 · 다른 위험은 확인 못 함'/);
});

test('Codex 재점검: 담당자 단계는 그 위치로 받은 자료일 때만, 담당자 단계로 울린 알림은 그렇게 적는다', async () => {
  const { overrideFor } = await import('../src/domain/levelOverride');
  const { dangerAlarmMessage } = await import('../src/domain/dangerAlarm');
  const o = { level: '위험' as const, confirmedAt: '2026-12-07T06:00:00Z', expiresAt: '2026-12-07T09:00:00Z' };
  const here = { lat: 34.88, lng: 128.62 };
  assert.deepEqual(overrideFor({ levelOverride: o, forLocation: { lat: 34.8801, lng: 128.6201 } }, here), o, '좌표 반올림 차이는 같은 위치');
  assert.equal(overrideFor({ levelOverride: o, forLocation: { lat: 35.1, lng: 129.0 } }, here), null, '지역을 바꾼 직후 예전 지역 자료');
  assert.equal(overrideFor({ levelOverride: o }, here), null, '받은 위치를 모르면 쓰지 않음');
  assert.match(dangerAlarmMessage({ address: '시험동', synthetic: false, operator: true }).body, /담당자 확인 단계 ‘위험’/);
  assert.match(dangerAlarmMessage({ address: '시험동', synthetic: false }).body, /관측 기반 위험 단계 ‘위험’/);
  for (const f of ['src/Dashboard.tsx', 'src/components/DangerAlarm.tsx', 'src/screens/Home.tsx', 'src/screens/SeniorHome.tsx']) assert.match(src(f), /overrideFor\(community, ?mockData\.userLocation\)/, f);
  assert.match(src('src/AppContext.tsx'), /setCommunity\(\{\.\.\.value,forLocation:asked\}\)/);
});

test('Codex 재점검: 재난문자를 못 받았으면 AI 입력에 "확인 못 함"(0건이 아님)', async () => {
  const { situationFacts, cleanFacts, ruleBrief } = await import('../src/domain/situationBrief');
  const f = situationFacts({ region: '시험시', synthetic: false, risk: { level: '주의', score: 40 } as any, weather: { currentRainfall: 12 }, alerts: [], alertsUnknown: true });
  assert.equal(f.alertsUnknown, true); assert.equal(cleanFacts(f)?.alertsUnknown, true);
  assert.match(ruleBrief(f).lines.join(' '), /재난문자 수신 확인 안 됨/);
  assert.match(ruleBrief({ ...f, cctv: '시험교 CCTV 물 고임', clusters: ['시험동 제보 3건'] }).lines.join(' '), /재난문자 수신 확인 안 됨/, 'CCTV·제보가 있어도');
  assert.match(src('src/Dashboard.tsx'), /alertsUnknown:!alertFeed\.allItems/);
  assert.match(src('src/server/riskOpinion.ts'), /alertsUnknown이 true면/); assert.match(src('src/server/situationBrief.ts'), /alertsUnknown이 true면/);
});

test('Codex 재점검: river.level 같은 점 이름도 한국어로, 과거 사례면 1시간 값은 "사후 관측"', async () => {
  const { cleanOpinion } = await import('../src/domain/riskOpinion');
  const o = cleanOpinion({ level: '경계', signals: [], reasons: ['river.level 3.2m, forecast1h 증가'], watch: 'river.status 변화 확인' })!;
  assert.equal(o.reasons[0], '하천 수위 3.2m, 1시간 예보 증가'); assert.equal(o.watch, '하천 상태 변화 확인');
  assert.deepEqual(o.signals, ['rain', 'river']);
  assert.equal(cleanOpinion({ level: '위험', signals: ['rain'], reasons: ['forecast1h 86mm'], watch: '수위 확인' }, true)!.reasons[0], '다음 1시간 실제 강수(사후 관측) 86mm');
});

test('Codex 최종: 반경 경계 근처 200m 이동은 새 응답 전 담당자 단계 안 씀, 예보만 근거면 칩은 예보 값, 경로 없는 우회 후보는 안 받음', async () => {
  const { overrideFor } = await import('../src/domain/levelOverride');
  const { signalChips } = await import('../src/domain/riskOpinion');
  const o = { level: '위험' as const, confirmedAt: '2026-12-07T06:00:00Z', expiresAt: '2026-12-07T09:00:00Z' };
  assert.equal(overrideFor({ levelOverride: o, forLocation: { lat: 34.880, lng: 128.62 } }, { lat: 34.8818, lng: 128.62 }), null);
  const facts = { region: '시험', synthetic: false, level: '판단 보류', score: null, rainNow: 0, forecast1h: 30, river: null, floodZone: null, alerts: [], clusters: [], shelters: { total: 0, closedOrFlooded: 0 } };
  assert.deepEqual(signalChips(facts, ['rain']), [{ key: 'rain', label: '+30mm' }]);
  assert.deepEqual(signalChips({ ...facts, rainNow: 12 }, ['rain']), [{ key: 'rain', label: '12mm' }]);
  assert.match(src('server.ts'), /c\.id\.startsWith\('DETOUR'\)&&c\.path\.length>1&&/);
});
