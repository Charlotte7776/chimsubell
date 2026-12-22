/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useEffect, useState } from 'react';
import { clearQrEntry, isQrEntry } from './domain/qrEntry';
import { AppProvider, useAppContext } from './AppContext';
import { BottomNavigation } from './components/BottomNavigation';
import { Home } from './screens/Home';
import { TRAINING_STEPS } from './domain/trainingFlow';
import { ScreenBoundary } from './components/ScreenBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import './operations.css';
import { DisplayPreferencesProvider, useDisplayPreferences } from './DisplayPreferences';
import './senior-mode.css';
import './round2.css';
import { LocationIntroduction } from './components/LocationIntroduction';
import { SkeletonScreen } from './components/Skeleton';
import { RainAlert } from './components/RainAlert';
import { DangerAlarm } from './components/DangerAlarm';
import { QueryLoadNotice } from './components/QueryLoadNotice';
import { seniorScreen } from './domain/seniorNavigation';
const SeniorMap=lazy(()=>import('./screens/SeniorMap').then(m=>({default:m.SeniorMap})));
const SeniorShelters=lazy(()=>import('./screens/SeniorShelters').then(m=>({default:m.SeniorShelters})));

const Onboarding=lazy(()=>import('./screens/Onboarding').then(m=>({default:m.Onboarding})));
const HazardMap=lazy(()=>import('./screens/HazardMap').then(m=>({default:m.HazardMap})));
const SafeRoute=lazy(()=>import('./screens/SafeRoute').then(m=>({default:m.SafeRoute})));
const RealTimeNav=lazy(()=>import('./screens/RealTimeNav').then(m=>({default:m.RealTimeNav})));
const DriverMode=lazy(()=>import('./screens/DriverMode').then(m=>({default:m.DriverMode})));
const ShelterList=lazy(()=>import('./screens/ShelterList').then(m=>({default:m.ShelterList})));
const More=lazy(()=>import('./screens/More').then(m=>({default:m.More})));
const Dashboard=lazy(()=>import('./Dashboard').then(m=>({default:m.Dashboard})));
const IncidentReplayWorkspace=lazy(()=>import('./replay/IncidentReplayWorkspace').then(m=>({default:m.IncidentReplayWorkspace})));
const ValidationWorkspace=lazy(()=>import('./validation/ValidationWorkspace').then(m=>({default:m.ValidationWorkspace})));
const DemoStudio=lazy(()=>import('./validation/DemoStudio').then(m=>({default:m.DemoStudio})));
const CitizenReport=lazy(()=>import('./components/CitizenReport').then(m=>({default:m.CitizenReport})));
const OperationsWorkspace=lazy(()=>import('./components/OperationsWorkspace').then(m=>({default:m.OperationsWorkspace})));
const OperationsDemo=lazy(()=>import('./control/OperationsDemo').then(m=>({default:m.OperationsDemo})));
const loading=<SkeletonScreen/>;

// 12-10 발표 QR로 들어오면 위치 정보 제공 동의 창을 바로 띄운다. 평소 주소는 첫 방문 소개 창 그대로.
// AppContext가 화면이 처음 뜰 때 동의 요청을 한 번 취소하므로, 그 뒤(ready)에 띄워야 창이 닫히지 않는다.
function FirstLocationPrompt() {
  const [fromQr] = useState(isQrEntry);
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  if (!fromQr) return <LocationIntroduction/>;
  return ready ? <LocationIntroduction start="gps" onDone={clearQrEntry}/> : null;
}

const AppContent = () => {
  const { currentScreen, isDriverMode, trainingStep, navigate } = useAppContext();
  const { seniorMode } = useDisplayPreferences();
  const visibleScreen = seniorMode ? seniorScreen(currentScreen) : currentScreen;
  useEffect(() => { if (seniorMode && currentScreen !== visibleScreen) navigate('home'); }, [seniorMode, currentScreen, visibleScreen, navigate]);

  // Driver mode overrides normal navigation
  if (!seniorMode && isDriverMode && currentScreen === 'driver') {
    return <ScreenBoundary><Suspense fallback={loading}><DriverMode /></Suspense></ScreenBoundary>;
  }

  return (
    <div className={`app-shell w-full max-w-md mx-auto bg-white h-[100dvh] relative shadow-2xl overflow-hidden${seniorMode ? ' senior-view' : ''}`}>
      <BottomNavigation /><QueryLoadNotice/><OfflineBanner/>
      {trainingStep!==null&&<div className="training-live-banner">합성 시연 {trainingStep+1}/5 · {TRAINING_STEPS[trainingStep].title}</div>}
      
      <div className="citizen-screen-frame" id="citizen-content" key={currentScreen}>
      <ScreenBoundary key={currentScreen}><Suspense fallback={loading}>
      {visibleScreen === 'onboarding' && <Onboarding />}
      {visibleScreen === 'home' && <Home />}
      {visibleScreen === 'map' && (seniorMode ? <SeniorMap/> : <HazardMap />)}
      {visibleScreen === 'route' && <SafeRoute />}
      {visibleScreen === 'nav' && <RealTimeNav />}
      {visibleScreen === 'driver' && <DriverMode />}
      {visibleScreen === 'shelter' && (seniorMode ? <SeniorShelters/> : <ShelterList />)}
      {visibleScreen === 'more' && <More />}
      {visibleScreen === 'report' && <CitizenReport />}
      </Suspense></ScreenBoundary>

      </div>
      {currentScreen !== 'onboarding' && <FirstLocationPrompt/>}
    </div>
  );
};

function AppRoute() {
  if(window.location.pathname === '/operations')return new URLSearchParams(window.location.search).get('mode')==='live'?<OperationsWorkspace/>:<OperationsDemo/>;
  if(window.location.pathname.startsWith('/validation'))return <ValidationWorkspace/>;
  if(window.location.pathname.startsWith('/demo'))return <DemoStudio/>;
  // Replay must not mount live polling, geolocation, navigation, or notification state.
  if (window.location.pathname.startsWith('/replay') || window.location.pathname === '/incident-replay') return <IncidentReplayWorkspace/>;
  const isDashboard = window.location.pathname.startsWith('/dashboard');
  return (
    <AppProvider>{!isDashboard&&<RainAlert/>}
      {isDashboard ? (
        <Dashboard />
      ) : (
        <div className="min-h-screen bg-[#dce1e9] flex justify-center">
          <AppContent />
        </div>
      )}
      {/* 11-15 접근성: 알림 띠는 화면 아래에 떠 있으므로 Tab 순서도 본문 뒤에 둔다(머리글보다 먼저 초점이 가지 않게). */}
      {!isDashboard&&<DangerAlarm/>}
    </AppProvider>
  );
}

export default function App(){
  return <DisplayPreferencesProvider><ScreenBoundary><Suspense fallback={loading}><AppRoute/></Suspense></ScreenBoundary></DisplayPreferencesProvider>;
}
