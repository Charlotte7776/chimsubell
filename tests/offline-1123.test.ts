// 11-23 휴대폰 확인: 비행기 모드에서 저장된 화면만 보이고, 다른 화면은 '불러오지 못했습니다'에 멈춰 있었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OfflineBannerView } from '../src/components/OfflineBanner';

test('offline banner tells the user the screen is saved and will refresh by itself', () => {
  assert.equal(renderToStaticMarkup(React.createElement(OfflineBannerView, { online: true })), '');
  const html = renderToStaticMarkup(React.createElement(OfflineBannerView, { online: false }));
  assert.match(html, /role="status"/); assert.match(html, /인터넷 연결이 끊겼어요/); assert.match(html, /자동으로 새 정보를 불러와요/);
  assert.match(fs.readFileSync('src/App.tsx', 'utf8'), /<OfflineBanner\/>/);
});

test('screen boundary reopens by itself when the server answers again', () => {
  const src = fs.readFileSync('src/components/ScreenBoundary.tsx', 'utf8');
  assert.match(src, /addEventListener\('online'/);
  assert.match(src, /fetch\('\/api\/health',\{cache:'no-store',signal:AbortSignal\.timeout\(\d+\)\}\)/); // 11-26: 응답 지연 대비 timeout
  assert.match(src, /window\.location\.reload\(\)/);
  assert.match(src, /자동으로 다시 열어요/);
});
