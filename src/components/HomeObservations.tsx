import React from 'react';
import { Waves, Database } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { HomeRainObservationCard } from './RainObservationTime';
import { ForecastCard } from './ForecastCard';
import { displayNumber, RiskEvidence } from './RiskEvidence';
import { riverObservationLabel } from '../domain/homePresentation';
import { DataReceptionCard } from './DataReceptionCard';
import { RiverEvidence } from './RiverEvidence';
import { RainScaleGuide } from './RainIntensityBadge';
import { useDisplayPreferences } from '../DisplayPreferences';
import { Skeleton } from './Skeleton';
import { ObservationSummary } from './ObservationSummary';

export function HomeObservations({compact=false}:{compact?:boolean}){
 const {seniorMode}=useDisplayPreferences();
 const {mockData,liveData,liveLoadingSources,trainingStep,demoState,isLiveLoading}=useAppContext();
 const synthetic=trainingStep!==null||demoState!=='평상시';
 const weatherPending=!synthetic&&liveLoadingSources.weather,riverPending=!synthetic&&liveLoadingSources.river;
 const options={observedAt:liveData?.weather.observedAt,now:Date.now(),synthetic,pending:weatherPending,offline:!navigator.onLine};
 const rainAvailable=synthetic||Boolean(mockData.aiAnalysis.factors?.find(f=>f.id==='rain')?.available);
 const riverAvailable=synthetic||Number.isFinite(mockData.weather.riverLevel),riverScored=Boolean(mockData.aiAnalysis.factors?.find(f=>f.id==='river')?.available);
 return <div className="observation-content observation-at-glance">
  <ObservationSummary rain={mockData.weather.currentRainfall} rainAvailable={rainAvailable} river={riverAvailable?mockData.weather.riverLevel:null} riverLabel={riverPending?'갱신 중':riverAvailable?riverObservationLabel(mockData.weather.riverLevelStatus,riverScored,synthetic,!!liveData?.river.standardWatershed):'수위 미확인'} weather={liveData?.weather} forecast={mockData.weather.expectedRainfall1h} {...options}/>
  {!seniorMode&&!compact&&<details className="fold-card observation-original"><summary>관측 시각·자료 출처 자세히</summary><div className="fold-body">
  {!synthetic&&isLiveLoading&&!liveData?<Skeleton lines={2} label="관측 지표를 불러오는 중"/>:<section className="home-weather-section" aria-label="핵심 관측지표"><div className="home-weather">
   <HomeRainObservationCard value={mockData.weather.currentRainfall} available={rainAvailable} {...options}/>
   <ForecastCard weather={liveData?.weather} now={options.now} pending={weatherPending} offline={options.offline} synthetic={synthetic} syntheticValue={mockData.weather.expectedRainfall1h}/>
   <article className="river-observation metric-tone tone-river" aria-busy={riverPending}><span><Waves size={19}/>하천수위</span><strong>{displayNumber(riverAvailable?mockData.weather.riverLevel:null)}<small>m</small></strong><p>{riverPending?riverAvailable?'수위 갱신 중 · 이전 값':'수위 조회 중':riverAvailable?riverObservationLabel(mockData.weather.riverLevelStatus,riverScored,synthetic,!!liveData?.river.standardWatershed):'수위 미확인'}</p></article>
  </div>{!synthetic&&riverAvailable&&!liveData?.river.basinMatched&&!liveData?.river.standardWatershed&&<p className="weather-scope-note">인근 관측소 수위 · 동일 유역 미확인 시 위험점수 제외</p>}</section>}
  <RainScaleGuide/><DataReceptionCard/><RiverEvidence/><RiskEvidence compact/>
  </div></details>}
 </div>;
}
