import React from 'react';
import { BookOpen, Navigation, Database, DoorOpen, MapPin, Bell } from 'lucide-react';
import { BRAND } from '../domain/brand';
import { BrandLogo } from './BrandLogo';

export function ServiceGuide({routeOnly=false}:{routeOnly?:boolean}) {
  return <div className="service-guide">
    {!routeOnly&&<details><summary><BrandLogo size={26}/>{BRAND.name}이라는 이름에는</summary><div><p><strong>{BRAND.slogan}</strong></p><p>{BRAND.meaning}</p><p>침수 위험을 살펴보도록 돕는 서비스이며, 실시간 침수 탐지나 안전한 통행을 보장하지는 않습니다. 침수 위험·대피 정보를 확인하고 현장 통제와 공식 안내를 우선하세요.</p></div></details>}
    {!routeOnly&&<details><summary><BookOpen size={22}/>처음 사용하는 방법</summary><div><ol><li>살펴볼 지역을 고릅니다. GPS를 허용하지 않아도 직접 선택할 수 있습니다.</li><li>홈에서 침수 위험과 비·수위 요약을 확인합니다.</li><li>‘주변 지도’에서 선택한 지역의 위험 지점을 살펴봅니다.</li><li>대피는 공식 안내를 먼저 확인하고 시설 개방·접근 상태를 따로 확인합니다.</li></ol></div></details>}
    <details><summary><Navigation size={22}/>경로 검사는 무엇을 뜻하나요?</summary><div><p>자동차 후보 경로를 수신된 침수·통제 정보와 대조합니다. ‘조건부 경로 후보’는 실제 통행 안전을 보장하지 않습니다.</p><p>비중첩은 받은 자료와 겹치지 않았다는 뜻입니다. 미신고 침수·누락 자료·마지막 접근 구간은 별도 확인이 필요합니다.</p><p>후보 제외는 검사한 후보의 결과이며 지역 전체가 통행 불가라는 뜻은 아닙니다. ‘재확인 필요’가 나오면 이전 검사로 이동하지 말고 최신 자료로 다시 검사하세요.</p><p>시설의 ‘가는 길 확인’을 누르면 도보·자동차를 고를 수 있습니다. 별도의 ‘경로검사’ 화면에서는 수신된 위험정보와 자동차 경로를 대조합니다.</p><p>시설 카드에서는 자동차는 카카오내비, 도보는 카카오맵으로 목적지만 연결합니다. 경로검사를 거친 결과가 아니며, 앱 안 도보 경로 검사는 제공하지 않습니다. 외부 앱이 다시 계산한 경로에는 침수벨의 침수·통제 검사가 적용되지 않습니다. 합성 시연에서는 외부 길 안내를 실행하지 않습니다.</p></div></details>
    <details><summary><DoorOpen size={22}/>대피시설에 바로 가도 되나요?</summary><div><p>등록 시설 목록은 현재 개방 승인이 아닙니다. 재난 상황에 따라 문을 열지 못할 수 있습니다.</p><p>현재 개방, 빈자리, 대피용 출입구, 마지막 보행 접근을 별도로 확인하세요. 등록 수용인원은 현재 남은 자리가 아닙니다.</p></div></details>
    {!routeOnly&&<><details><summary><Database size={22}/>위험 수준과 자료 시각 읽기</summary><div><p>관측 기반 참고 지수이며 침수 확률이나 공식 경보가 아닙니다. ‘낮음’도 안전 판정이 아닙니다.</p><p>자료 없음·표시 0건을 안전으로 해석하지 않습니다. 관측시각, 수신시각, 화면 조회시각은 서로 다릅니다.</p><p>인근 관측소 수위라도 적용 유역·기준이 확인되지 않으면 지역 위험점수에서 제외합니다.</p></div></details>
    <details><summary><Bell size={22}/>현재 제공하지 않는 기능</summary><div><p>공식 재난문자는 연계·수신 상태와 조회 지역에 따라 표시됩니다. 미수신·0건을 발령 없음이나 해제로 해석하지 않습니다. 휴대폰 재난문자·공식 대피명령·현장 통제가 우선입니다.</p><p>푸시 알림·실시간 시설 개방·침수심·앱 안 도보 경로 검사·앱 내부 회전별 내비게이션은 준비 중입니다. 회전·음성 길 안내와 도보 길찾기는 외부 전용 앱(카카오내비·카카오맵)에서 이용하며, 도보 경로에는 이 앱의 침수·통제 검사가 적용되지 않습니다. 앱이 닫혀 있을 때 재난 알림을 보내지 않습니다.</p></div></details></>}
  </div>;
}

export function LocationPrivacyGuide(){return <div className="guide-copy"><p>위치 권한을 허용하면 주변 공공데이터 조회를 위해 좌표를 RainPath 서버로 보냅니다. 주소·지도·경로 조회 과정에서 카카오 서비스에 좌표가 전달됩니다.</p><p>개인별 이동 이력은 저장하지 않습니다. 위험제보를 직접 제출하면 동의한 제보 지점·시각·내용·선택한 사진·영상을 보관합니다. 원문과 첨부는 운영자만 확인하고, 첨부의 촬영 위치 등 메타정보도 포함될 수 있습니다. 7일 경과 자료는 조회에서 제외하고 서버 운영 중 매시간·재시작 시 정리합니다. 승인된 위치·검토 요약은 지도·경로에 공개됩니다.</p></div>;}
