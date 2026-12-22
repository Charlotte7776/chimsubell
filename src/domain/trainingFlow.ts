import { scenarioData } from './demo';
import { assessRisk } from './risk';
import { selectRoute, distanceMeters } from './routing';
import type { MockData, RiskZone, RouteCandidate, Shelter } from '../types';

export const TRAINING_STEPS=[
  {title:'평상시',detail:'유효한 관측과 통제 목록을 확인하고 1차 시설을 추천합니다.'},
  {title:'집중호우',detail:'강수 증가로 내부 경계 단계에 진입합니다.'},
  {title:'침수 발생',detail:'수신 침수 도형과 직접경로가 겹쳐 우회 후보를 선택합니다.'},
  {title:'기존 경로 차단',detail:'우회 도로까지 통제되어 현재 시설로의 안내를 보류합니다.'},
  {title:'대피소 재추천',detail:'기존 시설을 제외하고 다른 시설의 접근 경로를 다시 검사합니다.'},
];
const start={lat:34.886,lng:128.614},primary={lat:34.886,lng:128.624},alternate={lat:34.883,lng:128.612};
export function trainingData(step:number):MockData {
  const data=scenarioData('호우주의보'),at=new Date().toISOString();
  const hazards:RiskZone[]=[];
  if(step>=2)hazards.push({id:'training-flood',name:'가상 침수구역',type:'침수',lat:34.886,lng:128.619,radius:0,geometryKind:'polygon',geometry:[{lat:34.885,lng:128.617},{lat:34.887,lng:128.617},{lat:34.887,lng:128.621},{lat:34.885,lng:128.621}],severity:'blocked',source:'합성 시연',description:'실제 침수 범위가 아닌 기능 시연 도형',observedAt:at});
  if(step>=3)hazards.push({id:'training-west',name:'가상 우회도로 통제',type:'통제',lat:34.8885,lng:128.614,radius:0,geometryKind:'line',geometry:[{lat:34.888,lng:128.614},{lat:34.889,lng:128.614}],severity:'blocked',source:'합성 시연',description:'기존 시설로 향하는 우회 구간 차단',observedAt:at});
  const shelter=(id:string,name:string,point:{lat:number;lng:number},closed=false):Shelter=>({id,name,...point,address:'거제 고현 일대 · 가상 시설 좌표',distance:distanceMeters(start,point)/1000,estimatedTimeWalk:10,estimatedTimeDrive:5,capacity:100,capacityAvailable:false,isHigherGround:false,wheelchairAccessible:false,status:closed?'폐쇄':'운영중',phone:'',source:'합성 시연 · 실제 시설이 아님'});
  data.userLocation={...start,address:'거제 고현 · 연속 시연 가상 위치'};
  data.shelters=[shelter('training-primary','가상 A 대피시설',primary,step>=4),shelter('training-alternate','가상 B 대피시설',alternate)];
  // Keep A as the initial training selection. At stage 4 it is explicitly closed.
  data.shelters[0].capacity=500;data.shelters[1].status=step>=4?'운영중':'폐쇄';
  data.riskZones=hazards;data.weather={currentRainfall:step===0?0:step===1?50:85,expectedRainfall1h:step===0?0:85,riverLevel:step===0?1.4:2.7,riverLevelStatus:step===0?'안전':'경계'};
  data.aiAnalysis=assessRisk({weather:{ok:true,observedAt:at,forecastAt:new Date(Date.now()+3600000).toISOString(),...data.weather},river:{ok:true,observedAt:at,status:data.weather.riverLevelStatus,thresholdAvailable:true,basinMatched:true,distanceKm:1,stationName:'가상 관측소'},traffic:{ok:true,fetchedAt:at,items:hazards}});
  data.lastUpdated='가상 단계 '+(step+1);return data;
}
export function trainingFlowRoute(data:MockData,target:Shelter) {
  const paths=target.id==='training-alternate'?[{id:'training-alternate-route',path:[start,alternate]}]:[
    {id:'training-direct',path:[start,primary]},
    {id:'training-detour',path:[start,{lat:34.891,lng:128.614},{lat:34.891,lng:128.624},primary]},
  ];
  const candidates:RouteCandidate[]=paths.map(p=>({...p,distanceKm:p.path.slice(1).reduce((s,v,i)=>s+distanceMeters(p.path[i],v),0)/1000,durationMinutes:p.id==='training-detour'?9:4,roadNames:['가상 노드 연결선'],guides:[],hazardIds:[],reasons:[],status:'candidate'}));
  return {...selectRoute(candidates,data.riskZones,{trafficOk:true,trafficAt:new Date().toISOString(),severeRain:data.weather.currentRainfall>=30,demo:true}),destination:target};
}
