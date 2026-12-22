import React from 'react';
import { MessageSquareText, Phone } from 'lucide-react';

// 11-22: 위험·경계일 때 119 전화와 119 문자 신고를 나란히 둔다. '듣기 어려워요'를 켜면 문자를 앞에 둔다.
// 위치는 자동으로 넣지 않는다(살피는 지역이 실제 위치가 아닐 수 있다). 사진·영상도 붙일 수 있다(소방청 안내).
export function Emergency119({ smsFirst = false, className = '' }: { smsFirst?: boolean; className?: string }) {
  const call = <a key="tel" className="e119-call" href="tel:119"><Phone size={20} aria-hidden="true"/>긴급 구조 119</a>;
  const sms = <a key="sms" className="e119-sms" href="sms:119"><MessageSquareText size={20} aria-hidden="true"/>119 문자 신고</a>;
  return <div className={`emergency-119 ${className}`.trim()} role="group" aria-label="긴급 신고">
    <div className="e119-buttons">{smsFirst ? [sms, call] : [call, sms]}</div>
    <small className="e119-note">문자에는 지금 있는 곳(주소·건물 이름)을 직접 적어 주세요. 사진도 보낼 수 있어요.</small>
  </div>;
}
