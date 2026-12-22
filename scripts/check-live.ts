const origin='http://localhost:3000';
async function json(path:string){
  const response=await fetch(origin+path,{signal:AbortSignal.timeout(65000)});
  if(!response.ok)throw new Error(`Local API HTTP ${response.status}`);
  return response.json();
}
const snapshot=await json('/api/live?lat=34.8806&lng=128.6211');
const first=snapshot.shelters.items?.[0];
const route=first?await json(`/api/directions?origin=128.6211,34.8806&destination=${first.lng},${first.lat}`):null;
const invalid=await fetch(origin+'/api/live?lat=0&lng=0');
if(invalid.status!==400)throw new Error('Invalid-coordinate guard failed');
if(route?.status!=='candidate'&&route?.path?.length)throw new Error('Unverified guidance path must be empty');
console.log(JSON.stringify({
  checkedAt:new Date().toISOString(),
  feeds:{weather:{ok:snapshot.weather.ok,message:snapshot.weather.message},river:{ok:snapshot.river.ok,station:snapshot.river.stationName},
    traffic:{ok:snapshot.traffic?.ok,records:snapshot.traffic?.totalCount},shelters:{ok:snapshot.shelters.ok,count:snapshot.shelters.items?.length}},
  risk:{level:snapshot.risk.level,coverage:snapshot.risk.coverage,score:snapshot.risk.score},
  routing:route?{status:route.status,candidateCount:route.candidates.length,pathPoints:route.path.length,message:route.message}:null,
  invalidCoordinateGuard:'pass'
},null,2));
