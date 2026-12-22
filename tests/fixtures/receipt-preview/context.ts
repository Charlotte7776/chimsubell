// Isolated browser fixture. No AppContext/live hooks or external APIs are loaded.
export const useAppContext=()=>({
  mockData:{userLocation:{lat:34.88,lng:128.62,address:'격리 합성 시험 위치 · 실제 GPS 아님'}},
  navigate:()=>{},demoState:'평상시',trainingStep:null,community:{reviewEnabled:true},communityError:null,
});
