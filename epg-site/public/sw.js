// Network first; the last copy of the page and the guide is used only when offline. Pictures are not stored.
const C = 'epg-4';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), guide = u.pathname.endsWith('.json');
  if (e.request.method !== 'GET' || !(u.origin === location.origin || guide)) return;
  const key = u.origin + u.pathname;   // without ?t=
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(x => x.put(key, c))); } return r; })
    .catch(async () => (await caches.match(key)) || Response.error()));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : clients.openWindow('/'))); });
