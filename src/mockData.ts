import { MockData, DemoState } from './types';

export const getMockData = (state: DemoState): MockData => {
  const baseData: MockData = {
    userLocation: { lat: 34.8806, lng: 128.6211, address: '경남 거제시 고현동' },
    weather: {
      currentRainfall: 0,
      expectedRainfall1h: 0,
      riverLevel: 1.2,
      riverLevelStatus: '안전',
    },
    riskZones: [],
    shelters: [
      {
        id: 's1', name: '고현동 행정복지센터', distance: 0.8, estimatedTimeWalk: 12, estimatedTimeDrive: 4,
        capacityAvailable: true, isHigherGround: true, wheelchairAccessible: true, status: '운영중', phone: '055-123-4567',
        lat: 34.8820, lng: 128.6230
      },
      {
        id: 's2', name: '거제중앙중학교 체육관', distance: 1.5, estimatedTimeWalk: 22, estimatedTimeDrive: 6,
        capacityAvailable: true, isHigherGround: true, wheelchairAccessible: false, status: '운영중', phone: '055-234-5678',
        lat: 34.8850, lng: 128.6200
      }
    ],
    routes: [
      { type: '도보', distance: 0.8, duration: 12, avoidedHazards: 0, isSafe: true },
      { type: '자동차', distance: 1.2, duration: 4, avoidedHazards: 0, isSafe: true },
    ],
    lastUpdated: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    aiAnalysis: { score: 10, reason: '강수량이 없고 하천 수위가 안정적입니다.' }
  };

  switch (state) {
    case '호우주의보':
      return {
        ...baseData,
        weather: { currentRainfall: 25, expectedRainfall1h: 40, riverLevel: 2.8, riverLevelStatus: '주의' },
        aiAnalysis: { score: 45, reason: '시간당 25mm의 비가 내리고 있어 저지대 주의가 필요합니다.' }
      };
    case '침수위험':
      return {
        ...baseData,
        weather: { currentRainfall: 60, expectedRainfall1h: 80, riverLevel: 4.5, riverLevelStatus: '경계' },
        riskZones: [
          { id: 'r1', type: '침수', name: '고현시장 교차로', lat: 34.8810, lng: 128.6220, description: '현재 15cm 침수 진행 중', radius: 100 }
        ],
        routes: [
          { type: '도보', distance: 1.1, duration: 16, avoidedHazards: 1, isSafe: true },
          { type: '자동차', distance: 1.5, duration: 5, avoidedHazards: 1, isSafe: true },
        ],
        aiAnalysis: { score: 75, reason: '고현시장 인근 배수 불량으로 침수가 시작되었습니다. 우회 경로를 권장합니다.' }
      };
    case '도로 통제':
      return {
        ...baseData,
        weather: { currentRainfall: 85, expectedRainfall1h: 100, riverLevel: 5.5, riverLevelStatus: '위험' },
        riskZones: [
          { id: 'r1', type: '침수', name: '고현시장 교차로', lat: 34.8810, lng: 128.6220, description: '도로 완전 침수', radius: 150 },
          { id: 'r2', type: '지하차도', name: '상동 지하차도', lat: 34.8780, lng: 128.6250, description: '침수 위험으로 진입 통제' },
          { id: 'r3', type: '통제', name: '거제중앙로 일부', lat: 34.8800, lng: 128.6200, description: '토사 유출 우려로 통제' }
        ],
        routes: [
          { type: '도보', distance: 1.4, duration: 20, avoidedHazards: 2, isSafe: true },
          { type: '자동차', distance: 2.8, duration: 10, avoidedHazards: 3, isSafe: true },
        ],
        aiAnalysis: { score: 95, reason: '다수의 도로가 통제되었습니다. AI가 실시간으로 가장 안전한 고지대 우회로를 탐색했습니다.' }
      };
    case '대피경로 재탐색':
       return {
        ...baseData,
        weather: { currentRainfall: 90, expectedRainfall1h: 120, riverLevel: 6.0, riverLevelStatus: '위험' },
        riskZones: [
          { id: 'r1', type: '침수', name: '고현시장 교차로', lat: 34.8810, lng: 128.6220, description: '도로 완전 침수', radius: 200 },
          { id: 'r2', type: '지하차도', name: '상동 지하차도', lat: 34.8780, lng: 128.6250, description: '침수 위험으로 진입 통제' }
        ],
        routes: [
          { type: '도보', distance: 1.5, duration: 22, avoidedHazards: 2, isSafe: true },
          { type: '자동차', distance: 3.0, duration: 12, avoidedHazards: 2, isSafe: true },
        ],
        aiAnalysis: { score: 98, reason: '기존 경로에 새로운 침수 구역이 감지되어 즉시 경로를 재계산했습니다.' }
      };
    case 'GPS 권한 거부':
       return {
         ...baseData,
         userLocation: { lat: 0, lng: 0, address: '위치 알 수 없음' }
       };
    case '네트워크 연결 끊김':
       return {
         ...baseData,
         lastUpdated: '15분 전 (오프라인)'
       };
    default:
      return baseData;
  }
};
