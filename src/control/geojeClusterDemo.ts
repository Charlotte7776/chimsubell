// 11-19 거제시 시연용 묶음 분석 입력. 시민 제보는 모두 가상(실제 신고·개인 아님),
// 재난문자는 2026-08 거제 호우 때 실제 발송 문자의 문장을 시각만 바꿔 쓴 것이다(시연 표시 필수).
// 좌표는 문자 속 장소의 카카오 검색 좌표 근처(시연 출발지 고현동 기준).
import type { Signal } from '../domain/signalClusters';

export const GEOJE_DEMO_NOTE = '시연 자료 · 가상 시민 제보 + 2026-08 거제 재난문자 문장(시각 변경)';

export function geojeDemoSignals(now = Date.now()): Signal[] {
  const at = (min: number) => new Date(now - min * 60000).toISOString();
  return [
    // 묶음 A: 고현천 하상도로
    { id: 'demo-alert-gohyeon', kind: 'alert', at: at(35), lat: 34.88461, lng: 128.62804, label: '통제·금지', place: '고현천 하상도로', text: '[거제시] 고현천 수위 상승으로 고현천 하상도로 전면 통제 중입니다. 우회 바랍니다.' },
    { id: 'demo-r1', kind: 'report', at: at(48), lat: 34.8849, lng: 128.6276, label: '침수', photos: 1, text: '고현천 옆 도로에 물이 발목까지 찼어요. 계속 올라오는 중이에요.' },
    { id: 'demo-r2', kind: 'report', at: at(41), lat: 34.8843, lng: 128.6286, label: '침수', photos: 1, text: '하상도로 쪽 길이 물에 잠겨서 차가 못 지나가요.' },
    { id: 'demo-r3', kind: 'report', at: at(30), lat: 34.8852, lng: 128.6291, label: '통행 불가', text: '천변 도로 차들이 돌아가고 있어요. 길이 물에 잠긴 것 같아요.' },
    { id: 'demo-r4', kind: 'report', at: at(18), lat: 34.8839, lng: 128.6270, label: '맨홀 역류', text: '고현천 근처 맨홀에서 물이 솟아요.' },
    // 묶음 B: 장평 디큐브 앞
    { id: 'demo-alert-jangpyeong', kind: 'alert', at: at(52), lat: 34.89107, lng: 128.61648, label: '통제·금지', place: '장평 디큐브 앞', text: '[거제시] 장평디큐브앞, 고현반다비 앞 교차로 침수로 차량 통제 중입니다.' },
    { id: 'demo-r5', kind: 'report', at: at(45), lat: 34.8907, lng: 128.6160, label: '침수', text: '디큐브 앞 사거리에 물이 많이 고였어요.' },
    { id: 'demo-r6', kind: 'report', at: at(27), lat: 34.8899, lng: 128.6168, label: '지하차도', photos: 1, text: '장평 지하차도 입구로 물이 흘러 들어가요.' },
    // 묶음 C: 수월천(문자 없음)
    { id: 'demo-r7', kind: 'report', at: at(22), lat: 34.8784, lng: 128.6524, label: '침수', place: '수월천', text: '수월천 산책로가 물에 잠겼어요.' },
    { id: 'demo-r8', kind: 'report', at: at(12), lat: 34.8789, lng: 128.6531, label: '침수', place: '수월천', text: '수월천 옆 주차장에 물이 들어와요.' },
    // 떨어진 1건(묶이지 않음)
    { id: 'demo-r9', kind: 'report', at: at(8), lat: 34.8560, lng: 128.5950, label: '침수', text: '서정천 근처 길에 물웅덩이가 커요.' },
  ];
}
