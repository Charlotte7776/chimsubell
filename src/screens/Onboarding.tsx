import React from 'react';
import { useAppContext } from '../AppContext';
import { LocationIntroduction } from '../components/LocationIntroduction';
import { BrandLogo } from '../components/BrandLogo';
import { BRAND } from '../domain/brand';
export function Onboarding() {
  const { navigate } = useAppContext();
  // 슬로건은 첫 화면에만 보인다(10-31 가족 이용자 제안).
  return <div className="mobile-screen onboarding-page"><div className="onboarding-logo"><BrandLogo size={164} title={`${BRAND.name} 로고`}/></div><h1>{BRAND.name}</h1><p className="onboarding-slogan">{BRAND.slogan}</p><p>{BRAND.tagline}</p><LocationIntroduction force onDone={() => navigate('home')}/></div>;
}
