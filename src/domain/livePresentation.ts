import type {LiveSnapshot,WeatherData} from '../types';
import {isFresh,RISK_POLICY,usableRain,usableForecast,usableTraffic} from './risk';
import {validTrafficItem} from './feedValidity';

// One freshness projection shared by citizen app and dashboard. Keep old values
// only in source evidence with original times, never in current metric cards.
export function currentLiveValues(snapshot:LiveSnapshot|null,now=Date.now(),offline=false) {
  const weather=snapshot?.weather??{ok:false},river=snapshot?.river;
  const rain=!offline&&usableRain(weather,now),forecast=!offline&&usableForecast(weather,now);
  const riverReady=!offline&&river?.ok&&Number.isFinite(river.waterLevel)&&isFresh(river.observedAt,RISK_POLICY.maxRiverAgeMinutes,now);
  const trafficReady=!offline&&usableTraffic(snapshot?.traffic,now);
  // 11-01: 실시간 목록 실패 시 서버가 보낸 '보관 명단'(archive:true)은 등록 시설 명단이라 시각과 무관하게 표시한다(수신 상태는 따로 '지연'으로 표시됨).
  const shelterArchive=(snapshot?.shelters as {archive?:boolean}|undefined)?.archive===true;
  const shelterReady=!offline&&snapshot?.shelters.ok&&Array.isArray(snapshot.shelters.items)&&(shelterArchive||isFresh(snapshot.shelters.fetchedAt,24*60,now));
  return {
    weather:{currentRainfall:rain?weather.currentRainfall!:NaN,expectedRainfall1h:forecast?weather.expectedRainfall1h!:NaN,
      riverLevel:riverReady?river!.waterLevel!:NaN,riverLevelStatus:riverReady?river!.status:undefined} as WeatherData,
    // 11-24 Codex 점검: 불량 1건·누락(omittedCount)이 있으면 정상 침수 핀까지 모두 사라졌다 → 최신 목록이면 정상 항목은 보여 주고,
    // 목록이 불완전하다는 것은 trafficReady(=0건을 '없음'으로 말할 수 있는지)로만 따로 표시한다.
    riskZones:!offline&&snapshot?.traffic?.ok&&Array.isArray(snapshot.traffic.items)&&isFresh(snapshot.traffic.fetchedAt,RISK_POLICY.maxTrafficAgeMinutes,now)?snapshot.traffic.items.filter(validTrafficItem).filter(zone=>!zone.expiresAt||!Number.isFinite(Date.parse(zone.expiresAt))||Date.parse(zone.expiresAt)>now):[],
    shelters:shelterReady?snapshot!.shelters.items!:[],
    hourly:forecast?(weather.hourly??[]).filter(hour=>Number.isFinite(Date.parse(hour.at))&&Date.parse(hour.at)>now&&Date.parse(hour.at)<=now+6*3600000):[],
    trafficReady,shelterReady,
  };
}
