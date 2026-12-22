import React from 'react';
import { useAppContext, type ScreenType } from '../AppContext';
import { Home, Map, Navigation, ShieldPlus, Menu, DoorOpen } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useDisplayPreferences } from '../DisplayPreferences';
import { seniorScreen } from '../domain/seniorNavigation';
import { BRAND } from '../domain/brand';
import { Pictogram } from './Pictogram';
const HomeIcon = ({size}: {size?:number}) => <Pictogram name="home" size={size}/>;
const MapIcon = ({size}: {size?:number}) => <Pictogram name="map" size={size}/>;
const ShelterIcon = ({size}: {size?:number}) => <Pictogram name="shelter" size={size}/>;

// Existing import name retained; navigation now lives in normal flow at the top.
export const BottomNavigation: React.FC = () => {
  const { currentScreen, navigate, isDriverMode } = useAppContext();
  const { seniorMode, setSeniorMode } = useDisplayPreferences();
  if (!seniorMode && (currentScreen === 'onboarding' || currentScreen === 'nav' || isDriverMode)) return null;
  const activeScreen = seniorMode ? (currentScreen==='route'||currentScreen==='nav'?'shelter':seniorScreen(currentScreen)) : currentScreen;
  const navItems: { id: ScreenType; label: string; icon: React.ElementType }[] = seniorMode ? [
    { id: 'home', label: '내 지역', icon: HomeIcon },
    { id: 'map', label: '지도', icon: MapIcon },
    { id: 'shelter', label: '대피시설', icon: ShelterIcon },
  ] : [
    { id: 'home', label: '홈', icon: HomeIcon },
    { id: 'map', label: '위험지도', icon: MapIcon },
    { id: 'route', label: '경로검사', icon: Navigation },
    { id: 'shelter', label: '대피시설', icon: ShelterIcon },
    { id: 'more', label: '더보기', icon: Menu },
  ];
  return <header className="citizen-header">
    <div className="citizen-brand-row"><button type="button" onClick={() => navigate('home')} aria-label={`${BRAND.name} 첫 화면`}><BrandLogo size={46}/><strong>{BRAND.name}</strong></button><button type="button" aria-pressed={seniorMode} onClick={() => { navigate('home'); setSeniorMode(!seniorMode); }}><Pictogram name={seniorMode ? 'standard' : 'senior'} size={32}/>{seniorMode ? '일반 화면' : '어르신 터치'}</button></div>
    <nav aria-label="주요 화면 내비게이션" className="primary-navigation">
      <div>{navItems.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={activeScreen === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={seniorMode ? 36 : 28} aria-hidden="true"/><span>{label}</span></button>)}</div>
    </nav>
  </header>;
};
