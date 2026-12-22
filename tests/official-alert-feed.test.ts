import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { alertFeedView, alertRegionFor, alertTimeLabel, parseAlertFeed } from '../src/domain/officialAlertFeed';
import { OfficialAlertPanel } from '../src/components/OfficialAlertFeed';
import { OfficialAlertNotice } from '../src/components/OfficialAlertNotice';
import { SeniorHomeView } from '../src/components/SeniorHomeView';
import { FreshnessBar } from '../src/components/DashboardPanels';
import { DataReceptionView } from '../src/components/DataReceptionCard';
import { assessRisk } from '../src/domain/risk';
import { homeDisclosure } from '../src/domain/homePresentation';
import type { OfficialMessages } from '../src/server/officialAlerts';

const now = Date.parse('2026-11-01T05:20:00Z');
const geoje = { lat: 34.8806, lng: 128.6211 }; // AppContext DEFAULT_LOCATION(고현)
const received: OfficialMessages = { state: 'received', source: '행정안전부 긴급재난문자', fetchedAt: new Date(now - 60000).toISOString(), totalCount: 20, unmatchedCount: 18, message: '조회한 자료에서 지역명이 일치한 문자입니다. 0건이어도 안전이나 대피명령 해제를 뜻하지 않습니다.',
  items: [{ id: '1', issuedAt: new Date(now - 3 * 3600000).toISOString(), text: '전신주 파손 사고로 아주동 버스 운행 일시 중단', regions: ['경상남도 거제시 아주동'], step: '안전안내', kind: '기타' },
    { id: '2', issuedAt: new Date(now - 2 * 3600000).toISOString(), text: '아주동 1개 차선 통행 재개', regions: ['경상남도 거제시 아주동'], step: '안전안내', kind: '기타' }] };

test('alert region for the default Geoje point is the 거제시 district-level representative point', () => {
  const region = alertRegionFor(geoje);
  assert.ok(region); assert.equal(region!.code, '4831000000'); assert.equal(region!.district, '거제시'); assert.equal(region!.town, '');
  assert.equal(alertRegionFor({ lat: 30, lng: 120 }), undefined); assert.equal(alertRegionFor(undefined), undefined);
});
test('feed view phases: synthetic/offline/loading never claim a working link; received sorts newest first', () => {
  for (const [opts, phase] of [[{ synthetic: true }, 'synthetic'], [{ offline: true }, 'offline'], [{ loading: true }, 'loading'], [{ failed: true }, 'error'], [{}, 'unlinked']] as const) {
    const v = alertFeedView({ result: null, now, ...opts }); assert.equal(v.phase, phase); assert.equal(v.items.length, 0);
    assert.doesNotMatch(v.title, /정상 수신|\d+건/);
  }
  const v = alertFeedView({ result: received, regionName: '경상남도 거제시', now });
  assert.equal(v.phase, 'received'); assert.equal(v.count, 2); assert.equal(v.items[0].id, '2'); assert.match(v.title, /최근 24시간 경상남도 거제시 2건/);
  const empty = alertFeedView({ result: { ...received, items: [], unmatchedCount: 20 }, now }); assert.match(empty.title, /해당 문자 없음 · 안전 뜻 아님/);
  const stale = alertFeedView({ result: { ...received, fetchedAt: new Date(now - 21 * 60000).toISOString() }, now }); assert.equal(stale.phase, 'stale');
  assert.equal(alertFeedView({ result: { ...received, fetchedAt: new Date(now - 16 * 60000).toISOString() }, now }).phase, 'received', 'a fifteen-minute server cache must not look stale on screen'); assert.match(stale.detail, /현재 발령 여부를 판단하지 않습니다/);
  const error = alertFeedView({ result: { state: 'error', source: 's', items: [], code: 'ALERT_API_RESULT_30', message: '재난문자 수신 실패 · 발령 여부 미확인.' }, now }); assert.equal(error.phase, 'error'); assert.equal(error.code, 'ALERT_API_RESULT_30');
  const unlinked = alertFeedView({ result: { state: 'unlinked', source: 's', items: [], message: 'm' }, now }); assert.equal(unlinked.phase, 'unlinked'); assert.match(unlinked.title, /미연계/);
  assert.match(alertTimeLabel(received.items[1].issuedAt, now), /2시간 전/);
});
test('parseAlertFeed pins the region and rejects malformed payloads', () => {
  const ok = { region: { code: '4831000000', name: '경상남도 거제시' }, checkedAt: new Date(now).toISOString(), alerts: received };
  assert.equal(parseAlertFeed(ok, '4831000000'), ok);
  for (const bad of [null, { ...ok, region: { code: '1100000000', name: '서울특별시' } }, { ...ok, alerts: { ...received, state: 'ok' } }, { ...ok, alerts: { ...received, items: [{ ...received.items[0], issuedAt: 'x' }] } }, { ...ok, alerts: { ...received, items: [received.items[0], received.items[0]] } }, { ...ok, alerts: { ...received, code: 'bad code' } }])
    assert.throws(() => parseAlertFeed(bad, '4831000000'), /ALERT_FEED_INVALID/);
  assert.throws(() => parseAlertFeed(ok, '0000000000'), /ALERT_FEED_INVALID/);
});
test('dashboard panel and compact notice render the received messages and keep the priority line', () => {
  const view = alertFeedView({ result: received, regionName: '경상남도 거제시', now });
  const panel = renderToStaticMarkup(React.createElement(OfficialAlertPanel, { view, now }));
  assert.match(panel, /data-alert-state="received"/); assert.match(panel, /정상 수신/); assert.match(panel, /아주동 1개 차선 통행 재개/); assert.match(panel, /전국 최근 문자 20건 중 지역 일치 2건/); assert.match(panel, /휴대폰 재난문자·공식 대피명령·현장 통제를 우선/); assert.match(panel, /위험지수에 반영되지 않습니다/);
  // Provider 밖에서는 기존 미연계 고정 문구 그대로(official-alert-disclosure 시험과 같은 보장).
  const notice = renderToStaticMarkup(React.createElement(OfficialAlertNotice, { compact: true }));
  assert.match(notice, /data-alert-state="unlinked"/); assert.match(notice, /공식 재난문자 미연계 · 현장 안내 우선/); assert.doesNotMatch(notice, /official-alert-items/);
});
test('senior home shows the live alert line when given, otherwise the static unlinked footnote', () => {
  const risk = assessRisk({ weather: { ok: true, currentRainfall: 0, expectedRainfall1h: 0 }, river: { ok: false }, traffic: { ok: false } } as any, now);
  const props = { risk, disclosure: homeDisclosure({ risk, snapshot: null, now }), locationLabel: '경남 거제시', lastUpdated: '14:20', rainValue: 0, rainAvailable: false, observation: { now }, onNavigate() {}, onChooseLocation() {}, onGps() {}, onRefresh() {} };
  const plain = renderToStaticMarkup(React.createElement(SeniorHomeView, props as any)); assert.match(plain, /공식 재난문자 미연계/);
  const live = renderToStaticMarkup(React.createElement(SeniorHomeView, { ...props, alertNotice: React.createElement('p', { className: 'test-alert' }, '재난문자 2건') } as any));
  assert.match(live, /test-alert/); assert.doesNotMatch(live, /senior-footnote/);
});
test('freshness bar and reception card switch the alert cell from 미연계 to the live state only when given', () => {
  const view = alertFeedView({ result: received, regionName: '경상남도 거제시', now });
  const bar = renderToStaticMarkup(React.createElement(FreshnessBar, { feeds: [], synthetic: false, now, alerts: view }));
  assert.match(bar, /재난문자[\s\S]*1분 전[\s\S]*정상 수신 · 지역 2건/); assert.match(bar, /data-alert-state="received"/);
  const unlinkedBar = renderToStaticMarkup(React.createElement(FreshnessBar, { feeds: [], synthetic: false, now })); assert.match(unlinkedBar, /재난문자[\s\S]*미연계/);
  const card = renderToStaticMarkup(React.createElement(DataReceptionView, { feeds: [], coverage: 0, alerts: view })); assert.match(card, /최근 24시간 경상남도 거제시 2건/); assert.match(card, /기관 수신 수와 별개/); assert.doesNotMatch(card, /공식 재난문자 미연계/);
});
