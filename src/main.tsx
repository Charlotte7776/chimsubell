import './polyfills'; // 11-26 오래된 브라우저 대비. 다른 모듈보다 먼저 실행되도록 맨 위에 둔다.
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './ui-refinement.css';
import './bigeuman.css';
import {ErrorBoundary} from './components/ErrorBoundary';
import {hasNativeAlarm} from './components/nativeAlarmBridge';
import {startInStandardView} from './domain/displayPreferences';
import {markQrEntry} from './domain/qrEntry';

// 11-12 안드로이드 앱(0.3.0+) 안에서는 앱이 상태 표시줄 여백을 이미 두므로 웹의 safe-area 여백을 빼서
// 머리글 위 흰 공간이 두 번 생기지 않게 한다(in-app 클래스 → css에서 padding-top:0).
if (hasNativeAlarm()) document.documentElement.classList.add('in-app');

// 12-10 발표 QR로 들어오면 일반 화면부터 보여 준다(화면을 그리기 전에 한 번만).
try {
  if (startInStandardView(window.location.search, window.localStorage)) markQrEntry();
} catch { /* 저장소가 막힌 브라우저는 원래 일반 화면으로 시작한다 */ }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js')
    // 11-26 워커가 이미 설치돼 있으면 새 배포의 화면 파일을 미리 받아 두라고 알린다(오프라인 대비).
    .then(() => navigator.serviceWorker.ready).then(r => r.active?.postMessage({type: 'rainpath-precache'})).catch(() => {}));
}

import './compact-ui.css';
import './route-handoff.css';

import './observation-ui.css';

import './chimsubell.css';

import './family-feedback.css';
import './one-screen-ui.css';

import './release-flow.css';
import './control/control-refinement.css';
import './control/incident.css';
import './control/unify.css';
// 11-01 위험 단계 색 통일(녹·노·빨)은 마지막에 둔다.
import './risk-colors.css';
import './family-1101.css';
// 11-19 2단계 위험 판단 카드(위험/대비).
import './alert-check-1119.css';
import './shelter-picks-1119.css';
import './control/shelter-cctv-1120.css';
import './control/ops-1124.css'; // 11-24 개선안 6~11(사건·제보 흐름, 공통 머리줄 등)
import './control/control-topbar.css'; // 11-24 관제 공통 상단 바(시험에서 컴포넌트를 직접 불러오므로 CSS는 여기서)
// 11-15 접근성 점검 반영(200% 확대·알림 띠·명도 대비·동의 체크박스)은 맨 마지막.
import './a11y-1115.css';
