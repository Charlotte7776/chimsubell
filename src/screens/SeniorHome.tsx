import React, { useState } from 'react';
import { useAppContext } from '../AppContext';
import { HomeObservations } from '../components/HomeObservations';
import { SeniorHomeView } from '../components/SeniorHomeView';
import { LocationIntroduction } from '../components/LocationIntroduction';
import { homeDisclosure } from '../domain/homePresentation';
import { AreaMapPreview } from '../components/AreaMapPreview';
import { queryLocationLabel } from '../components/queryLocationLabel';
import { useDisplayPreferences } from '../DisplayPreferences';
import { OfficialAlertNotice } from '../components/OfficialAlertNotice';
import { useAlertCheck, combinedLight } from '../components/AlertCheckCard';
import { useLevelVibration } from '../components/useLevelVibration';
import { useVoiceExtras } from '../components/useShelterPicks';
import { displayLevel, overrideFor } from '../domain/levelOverride';

export function SeniorHome() {
  const { mockData, liveData, liveLoadingSources, demoState, trainingStep, hasGpsLocation, gpsLoading, isLiveLoading, liveError, community, communityError, navigate, requestCurrentLocation, refreshLiveData } = useAppContext();
  const { voiceGuide, a11y, saved, setA11yOn, setPreset, setFeature, textScale, setTextScale } = useDisplayPreferences();
  const check = useAlertCheck();
  const voiceExtras = useVoiceExtras(check);
  const [locationPicker,setLocationPicker] = useState(false);
  const synthetic = trainingStep !== null || demoState !== '평상시', offline = !navigator.onLine;
  const risk = mockData.aiAnalysis;
  const observation = { observedAt:liveData?.weather.observedAt, now:Date.now(), synthetic, pending:!synthetic && liveLoadingSources.weather, offline };
  // 11-22: 단계별 진동은 음성과 따로(같은 지역·같은 단계에서는 한 번만). 시연·훈련 중에는 울리지 않는다.
  // 12-07 관제 담당자가 올린 단계(올리기만·3시간). 시연·훈련 중에는 쓰지 않는다.
  const operator = !synthetic ? overrideFor(community, mockData.userLocation) : null;
  useLevelVibration(a11y.on && a11y.vibrate && !synthetic, `${mockData.userLocation.lat},${mockData.userLocation.lng}`, displayLevel(combinedLight(risk, check), operator));
  const disclosure = homeDisclosure({risk,snapshot:liveData,loading:isLiveLoading,pending:liveLoadingSources,synthetic,offline});
  return <><SeniorHomeView risk={risk} disclosure={disclosure} locationLabel={queryLocationLabel(mockData.userLocation, hasGpsLocation && !synthetic)} lastUpdated={mockData.lastUpdated}
    weather={synthetic ? {ok:true,expectedRainfall1h:mockData.weather.expectedRainfall1h} : liveData?.weather}
    rainValue={mockData.weather.currentRainfall} rainAvailable={synthetic || Boolean(risk.factors?.find(factor => factor.id === 'rain')?.available)} observation={observation}
    synthetic={synthetic} offline={offline} gpsLocation={hasGpsLocation} gpsLoading={gpsLoading} loading={isLiveLoading} error={liveError}
    initialLoading={!synthetic && isLiveLoading && !liveData} voice={voiceGuide} a11y={a11y} a11ySaved={saved} onMaster={setA11yOn} onPreset={setPreset} onFeature={setFeature} textScale={textScale} onTextScale={setTextScale}
    communityNotice={communityError || (community?.hazards.some(zone=>zone.id.startsWith('citizen:')||zone.id.startsWith('confirmed:')) ? '운영자가 검토한 시민 제보가 주변에 있어요. 공식 경보와 구분하여 지도에서 확인해 주세요.' : null)}
    onNavigate={navigate} onChooseLocation={() => setLocationPicker(true)} onGps={() => {void requestCurrentLocation();}} onRefresh={() => {void refreshLiveData();}}
    observations={<HomeObservations/>} mapPreview={<AreaMapPreview simple collapsed/>} alertNotice={<OfficialAlertNotice compact senior/>} alertCheck={check} operator={operator} voiceExtras={voiceExtras}
    tiles={{rain:synthetic||risk.factors?.find(f=>f.id==='rain')?.available?mockData.weather.currentRainfall:null,forecast:Number.isFinite(mockData.weather.expectedRainfall1h)?mockData.weather.expectedRainfall1h:null,river:Number.isFinite(mockData.weather.riverLevel)?mockData.weather.riverLevel:null,shelters:mockData.shelters.length}}/>
    {locationPicker && <LocationIntroduction force start="manual" onDone={() => setLocationPicker(false)}/>}</>;
}
