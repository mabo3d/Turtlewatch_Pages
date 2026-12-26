importScripts('./vendor-assets.js');
const CACHE = 'turtlewatch-shell-0.1.0-dev.24-shared-vault-autoopen3';
const ASSETS = ["./simulation/sarah.js","./simulation/store.js","./simulation/ui.js",'./','./sw.js','./index.html','./style.css','./ui/tokens.css','./ui/components.js','./ui/help-data.js','./ui/help-ui.js','./ui/preferences-ui.js','./core/view-settings.js','./main.js','./onboarding.js','./daily/contracts.js','./daily/daily.js','./daily/ui.js','./daily/weighted.js','./daily/weighted-ui.js','./symptoms/contracts.js','./symptoms/store.js','./symptoms/ui.js','./treatment/contracts.js','./treatment/amounts.js','./treatment/cycle.js','./treatment/store.js','./treatment/ui.js','./context/contracts.js','./context/adapters.js','./context/store.js','./context/ui.js','./calendar/model.js','./calendar/settings.js','./calendar/ui.js','./calendar/trend.js','./calendar/chart.js','./analysis/core.js','./analysis/reference.js','./analysis/trends.js','./analysis/timeline.js','./analysis/rules.js','./analysis/adapter.js','./analysis/ui.js','./analysis/view-model.js','./manifest.webmanifest','./core/contracts.js','./core/vault.js','./core/crypto.js','./core/repository-contracts.js','./core/repository-crypto.js','./core/repository.js','./core/backup.js','./core/backup-ui.js','./lab/recognition.js','./lab/catalog.js','./lab/contracts.js','./lab/manual.js','./lab/manual-ui.js','./lab/structured.js','./lab/import.js','./lab/import-contracts.js','./lab/import-ui.js','./lab/evidence.js','./lab/archive.js','./lab/original-view.js','./lab/archive-ui.js','./lab/scan-geometry.js','./lab/scan-adapter.js','./lab/scan-contracts.js','./lab/scan.js','./lab/xlsx.js','./lab/adapters.js','./lab/ui.js','./vendor-assets.js','./assets/icon-192.png','./assets/icon-512.png'];
const URLS = [...ASSETS,...self.TW_VENDOR_ASSETS].map(x=>new URL(x,self.registration.scope).href);
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(URLS.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
// Activate the verified app shell immediately so clients do not retain an old module build.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) if(name.startsWith('turtlewatch-shell-') && name!==CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  // A fragment selects an in-app route; it is not part of a static resource.
  // Only the explicit shell cache-buster is normalized; other queries remain blocked.
  const resource=new URL(req.url);resource.hash='';
  const shellPath=new URL('./',self.registration.scope).pathname;
  const indexPath=new URL('./index.html',self.registration.scope).pathname;
  const cacheBustShell=(resource.pathname===shellPath||resource.pathname===indexPath)&&resource.searchParams.has('v');
  if(cacheBustShell)resource.search='';
  if(req.method!=='GET'||!URLS.includes(resource.href)){event.respondWith(Response.error());return;}
  event.respondWith((async()=>{const cache=await caches.open(CACHE);return await cache.match(resource.href)||Response.error();})());
});
self.addEventListener('message',event=>{
  if(event.data!=='verify-shell'||!event.ports[0])return;
  event.waitUntil((async()=>{const c=await caches.open(CACHE);const ok=(await Promise.all(URLS.map(u=>c.match(u)))).every(Boolean);event.ports[0].postMessage({ok,cache:CACHE,assets:URLS.length});})());
});
