import React, { useEffect, useState } from 'react';

// 11-23 사용자 의견: 비행기 모드에서 앱을 열면 저장해 둔 화면만 보여서 끊긴 줄 모른다.
// 인터넷이 끊기면 화면 위에 알리고, 다시 연결되면 사라진다(새 정보는 AppContext가 'online' 때 자동으로 다시 받는다).
export function OfflineBannerView({ online }: { online: boolean }) {
  if (online) return null;
  return <p className="offline-banner" role="status">인터넷 연결이 끊겼어요 · 저장된 화면이에요. 연결되면 자동으로 새 정보를 불러와요.</p>;
}
export function OfflineBanner() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return <OfflineBannerView online={online}/>;
}
