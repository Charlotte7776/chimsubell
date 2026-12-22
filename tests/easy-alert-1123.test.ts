import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { queryRegions } from '../src/domain/nationalRegions';
import { resolve } from 'node:path';
import { easyProblem, cleanEasy, originalActs } from '../src/domain/easyAlert';
import { parseAlertFeed } from '../src/domain/officialAlertFeed';
import { AlertPlaceStore } from '../src/server/alertPlaces';

const BLOCK = '현재 극심한 강우로 용남면 미진이지비아 2차 지하통로에 침수가 발생하여 통행이 불가하오니 우회하여 주시기 바랍니다. [통영시]';
const EVAC = '문동저수지의 월류 위험이 높은 상황으로 인근 주민들은 즉시 고지대로 대피하시기 바랍니다.[거제시]';
const LIFT = '오늘 침수로 통제되었던 두송대선터널의 배수작업이 완료되어 통행을 재개함을 알려드립니다.[사하구]';
const COND = '오늘 05:20 전남(영암) 호우경보. 하천 주변, 계곡, 급경사지, 농수로 등 위험지역 출입 금지, 대피권고를 받으면 즉시 대피하세요. [행정안전부]';
const ok = (o: string, ko: string, act = '통제', en = '') => easyProblem(o, { ko, en, act });

test('통과: 실제 50건 시험에서 맞게 바꾼 문장', () => {
  assert.equal(ok(BLOCK, '용남면 미진이지비아 2차 지하통로는 물이 차서 지나갈 수 없어요. 다른 길로 가세요.'), null);
  assert.equal(ok(EVAC, '문동저수지 근처에 계시면 바로 높은 곳으로 피하세요.', '대피', 'Residents near Mundong Reservoir should move to higher ground now.'), null);
  assert.equal(ok(LIFT, '두송대선터널은 물이 다 빠져서 다시 지나갈 수 있어요.', '해제'), null);
  assert.equal(ok(COND, '위험한 곳에 가지 마시고, 대피하라고 하면 바로 피하세요.', '대피'), null);
});

test('걸러냄: 행동이 바뀌거나 빠지면', () => {
  assert.match(ok(COND, '하천, 계곡 같은 위험한 곳에는 가지 마세요.', '주의')!, /대피가 빠짐/);
  assert.match(ok(BLOCK, '용남면 지하통로에 물이 찼어요. 조심하세요.')!, /통제가 빠짐/);
  assert.match(ok('03:20 성산읍 인근 50mm/h 이상 강한 비로 침수 등 우려', '물이 찰 수 있으니 조심하세요. 낮은 곳은 피하세요.', '주의')!, /원문에 없는 대피/);
  assert.match(ok(LIFT, '두송대선터널 소식이에요. 조심하세요.', '해제')!, /해제가 빠짐/);
  assert.match(ok(EVAC, '문동저수지 근처는 안전합니다. 높은 곳으로 피하세요.', '대피')!, /안심 표현/);
});

test('걸러냄: 원문에 없는 숫자·장소, 한자, 길이', () => {
  assert.match(ok(BLOCK, '오후 3시부터 지하통로는 못 가요.')!, /원문에 없는 숫자 3/);
  assert.match(ok(BLOCK, '고현천교차로는 못 가요. 다른 길로 가세요.')!, /원문에 없는 장소/);
  assert.match(ok(BLOCK, '지하통로는 아주 强한 비로 못 가요.')!, /한자/);
  assert.match(ok(BLOCK, '못 가요'.repeat(30))!, /길이/);
  assert.equal(ok('2026.8.17.(월) 06:00부터 버스 운행 중단', '8월 17일 아침 6시부터 버스가 다니지 않아요.', '안내'), null, '날짜 표기를 바꿔도 숫자는 같다');
});

test('원문 행동 읽기', () => {
  assert.deepEqual(originalActs(EVAC), { evac: true, block: false, lift: false });
  assert.equal(originalActs('하천 주변에 계신 분은 안전한 곳으로 이동').evac, true);
  assert.equal(originalActs(LIFT).lift, true);
});

test('화면도 같은 검사를 다시 한다: 뜻이 바뀐 저장분은 보여 주지 않음', () => {
  const feed = { region: { code: '4831000000', name: '' }, checkedAt: new Date().toISOString(), alerts: { state: 'received', message: 'ok', items: [
    { id: 'a', issuedAt: new Date().toISOString(), text: EVAC, regions: ['경상남도 거제시'], step: '안전안내', kind: '기타', easy: { ko: '문동저수지 근처에 계시면 바로 높은 곳으로 피하세요.', en: 'Move to higher ground.', act: '대피' } },
    { id: 'b', issuedAt: new Date().toISOString(), text: EVAC, regions: ['경상남도 거제시'], step: '안전안내', kind: '기타', easy: { ko: '저수지 소식이에요.', en: '', act: '안내' } },
  ] } };
  const region = queryRegions.find(r => r.district && !r.town);
  assert.ok(region, '지역표에 시·군·구가 있어야 한다');
  feed.region = { code: region!.code, name: region!.name };
  const parsed = parseAlertFeed(feed, region!.code);
  assert.ok(parsed.alerts.items[0].easy); assert.equal(parsed.alerts.items[1].easy, undefined);
});

test('예전 기록(쉬운 말 없음)은 다시 해석하고, 결과를 문자에 붙인다', async () => {
  const path = resolve('tests', '.tmp-easy-store.json');
  const store = new AlertPlaceStore(path, async () => [], async () => ({ places: [], easy: cleanEasy(EVAC, { easy: '문동저수지 근처에 계시면 바로 높은 곳으로 피하세요.', english: 'Move to higher ground now.', act: '대피' }) }));
  await store.run([{ id: 'x', text: EVAC, regions: ['경상남도 거제시'] }]);
  const [item] = store.attach([{ id: 'x', text: EVAC }]);
  assert.equal(item.easy?.act, '대피');
  rmSync(path, { force: true });
});

test('화면 연결: 어르신·일반 홈 카드, 문자 목록, 음성', () => {
  assert.match(readFileSync(resolve('src/components/SeniorHomeView.tsx'), 'utf8'), /<EasyAlertLine /);
  assert.match(readFileSync(resolve('src/components/CurrentSituation.tsx'), 'utf8'), /<EasyAlertLine /);
  assert.match(readFileSync(resolve('src/components/OfficialAlertFeed.tsx'), 'utf8'), /m\.easy/);
  assert.match(readFileSync(resolve('src/components/useShelterPicks.ts'), 'utf8'), /easyOfCheck\(check\)\?\.ko/);
});
