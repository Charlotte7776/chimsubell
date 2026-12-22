import { getMockData } from '../mockData';
import { assessRisk } from './risk';
import { selectRoute, distanceMeters } from './routing';
import type { DemoState, MockData, RouteCandidate, Shelter } from '../types';
import { isPastEvent, pastEventData } from './pastEvents';
export function scenarioData(state: DemoState): MockData {
  // 11-24 과거 사건(오송·거제): 보존 기록으로 만든 화면 자료.
  if(isPastEvent(state))return pastEventData(state);
  const data=getMockData(state),now=new Date().toISOString();
  if(state!=='GPS 권한 거부')data.userLocation={lat:34.8772,lng:128.6185,address:'경남 거제시 · 가상 출발지'};
  data.riskZones=data.riskZones.map(z=>({...z,source:'공모전 가상 시나리오',severity:'blocked',approximate:true}));
  data.shelters=data.shelters.map(s=>({...s,distance:Number((distanceMeters(data.userLocation,s)/1000).toFixed(2)),phone:'',source:'시연용 가상 시설'}));
  data.aiAnalysis=assessRisk({
    weather:{ok:true,observedAt:now,forecastAt:new Date(Date.now()+3600000).toISOString(),...data.weather},
    river:{ok:true,observedAt:now,status:data.weather.riverLevelStatus,thresholdAvailable:true,basinMatched:true,distanceKm:1,stationName:'가상 수위 관측소'},
    traffic:{ok:true,fetchedAt:now,items:data.riskZones},
  });
  if(state==='네트워크 연결 끊김'||state==='GPS 권한 거부')data.aiAnalysis=assessRisk({weather:{ok:false},river:{ok:false},traffic:{ok:false}});
  return data;
}
export function scenarioRoute(data: MockData,target: Shelter) {
  if(!data.userLocation.lat||data.aiAnalysis.level==='판단 보류')return selectRoute([],[],{trafficOk:false,severeRain:false,demo:true});
  const start=data.userLocation;
  const direct=[start,...data.riskZones.slice(0,1),target];
  const geoje=Math.abs(start.lat-34.88)<0.05&&Math.abs(start.lng-128.62)<0.05;
  const detour=geoje?[start,{lat:34.876,lng:128.617},{lat:34.887,lng:128.617},{lat:34.887,lng:target.lng},target]:[start,{lat:start.lat-0.004,lng:start.lng},{lat:start.lat-0.004,lng:target.lng},target];
  const make=(id:string,path:Array<{lat:number;lng:number}>):RouteCandidate=>({
    id,path,roadNames:['시연 도로'],guides:[],distanceKm:path.slice(1).reduce((s,p,i)=>s+distanceMeters(path[i],p),0)/1000,
    durationMinutes:id==='demo-direct'?4:9,hazardIds:[],reasons:[],status:'candidate'
  });
  return {...selectRoute([make('demo-direct',direct),make('demo-detour',detour)],data.riskZones,{
    trafficOk:true,trafficAt:new Date().toISOString(),severeRain:data.weather.currentRainfall>=30,demo:true,
  }),destination:{lat:target.lat,lng:target.lng}};
}
