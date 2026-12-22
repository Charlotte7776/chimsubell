import React from 'react';
import { useAppContext } from '../AppContext';
import { X, Navigation, AlertOctagon, Car } from 'lucide-react';
import { nonWeatherClosure } from '../domain/risk';
import { combinedLight, useAlertCheck } from '../components/AlertCheckCard';
export function DriverMode(){
  const {setDriverMode,navigate,mockData,liveRoute,routeExpired}=useAppContext();
  // 11-24 점검: 첫 위험정보가 공사·사고 통제면 침수 위험처럼 크게 보였다 → 침수 관련 위험정보만.
  const risk=mockData.aiAnalysis,zone=mockData.riskZones.find(z=>!nonWeatherClosure(z));
  // 11-24 Codex 점검: 홈·알림은 재난문자로 '위험'인데 운전 모드는 보조지수만 보여 '낮음'이었다 → 같은 최종 단계.
  const check=useAlertCheck(),level=combinedLight(risk,check);
  const high=level==='위험'||level==='경계'||(risk.score??0)>=65;
  return <div className="driver-screen">
    <header><span><Car size={24}/>운전자 모드</span><button aria-label="운전자 모드 종료" onClick={()=>{setDriverMode(false);navigate('home');}}><X size={26}/></button></header>
    <main><AlertOctagon size={72} className={high?'text-red-400':'text-blue-400'}/>
      <p className="eyebrow">주변 위험 판단</p><h1>{level??'판단 보류'}</h1>
      <p>{check.state==='triggered'&&level!==risk.level?check.brief:zone?`${zone.name} · ${zone.description}`:risk.actions?.[0]}</p>
      <div className="driver-note">{liveRoute?.status==='candidate'&&!routeExpired?'검사한 후보 경로가 있습니다.':'아직 운행 경로의 통행 가능 여부를 확인하지 않았습니다.'}</div>
      <button className="primary-button" onClick={()=>navigate('route')}><Navigation size={23}/>침수 회피 경로 확인</button>
    </main><footer>안전한 곳에 정차한 뒤 조작하세요.</footer>
  </div>;
}
