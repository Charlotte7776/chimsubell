// 11-26 v11: 설치할 때 화면 파일(JS·CSS) 전체를 미리 받아, 한 번도 열지 않은 화면도 오프라인에서 열리게 한다(Codex P2).
// 12-10 v12: 큰 원본 그림 두 장(822KB·760KB)을 미리 받지 않는다.
const CACHE = 'rainpath-v12-light-images-20261210';

// 11-01 위험 전환 알림(페이지가 showNotification 으로 띄움)을 누르면 앱 창을 앞으로 가져온다.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(client => 'focus' in client);
    if (open) return open.focus();
    return self.clients.openWindow(target);
  }));
});
const APP_SHELL = ['/', '/manifest.webmanifest', '/brand/chimsubell/chimsubell-mark-384.webp', '/brand/chimsubell/chimsubell-icon-192.png', '/brand/chimsubell/chimsubell-icon-512.png'];

// 화면 파일 목록(빌드가 만든 /asset-manifest.json)을 받아 하나씩 저장한다. 일부가 실패해도 설치는 계속한다.
async function precacheAssets(cache) {
  try {
    const response = await fetch('/asset-manifest.json', { cache: 'no-store' });
    if (!response.ok) return;
    const manifest = await response.json();
    const files = Array.isArray(manifest.files) ? manifest.files.filter(f => typeof f === 'string' && /^\/assets\/[^/]+\.(js|css)$/.test(f)) : [];
    await Promise.all(files.map(async f => { try { if (!(await cache.match(f))) await cache.add(f); } catch (e) { /* 다음 방문 때 저장 */ } }));
  } catch (e) { /* 목록 없음: 방문한 화면만 저장 */ }
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_SHELL).then(() => precacheAssets(cache))));
});

// 새 버전이 배포되면 페이지가 알려 줄 때 새 목록을 다시 받는다.
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'rainpath-precache') event.waitUntil(caches.open(CACHE).then(precacheAssets));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('rainpath-') && key !== CACHE).map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const isShell = event.request.mode === 'navigate';
  const isAsset = url.pathname.startsWith('/assets/') || APP_SHELL.includes(url.pathname);
  if (!isShell && !isAsset) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    if (isShell) return (await caches.match('/')) || new Response('오프라인 상태입니다.', {status:503});
    return new Response('', {status:503});
  }));
});
