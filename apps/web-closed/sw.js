/**
 * يحل محل عامل الويب القديم عند من ثبّت الصفحة: يمسح نسخة الواجهة المخزّنة وحدها، ثم يلغي نفسه ويعيد فتح الصفحة المغلقة.
 * لا يلمس localStorage ولا IndexedDB.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('vantara-shell-')) await caches.delete(name);
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate('/').catch(() => {});
})()));
