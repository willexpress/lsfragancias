// Avisos do painel no celular (pedido novo, avaliação, avise-me, cesta parada)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: 'Aviso da loja', texto: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Aviso da loja', {
    body: d.texto || '', icon: '/admin/icone-192.png', badge: '/admin/icone-192.png',
    tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || '/admin/' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/admin/', self.location.origin).href;
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of L) if (c.url.includes('/admin')) { await c.focus(); try { await c.navigate(url); } catch {} return; }
    await self.clients.openWindow(url);
  })());
});
