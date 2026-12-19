// Versioned, same-origin offline shell. A new release caches all files before activation.
const CACHE='driveledger-v2.0.0';
const ASSETS=['./','index.html','manifest.webmanifest','app.css','app.js','config.js','ui.js','calc.js','db.js','charts.js','csv.js','icon-192.png','icon-512.png'];
const assetURLs=new Set(ASSETS.map(x=>new URL(x,self.registration.scope).href));
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'})))));
});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('driveledger-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  const u=new URL(e.request.url);u.search='';u.hash='';
  if(e.request.mode==='navigate'&&u.href.startsWith(self.registration.scope)){
    e.respondWith(caches.open(CACHE).then(async c=>await c.match('index.html')||fetch(e.request)));return;
  }
  if(assetURLs.has(u.href))e.respondWith(caches.open(CACHE).then(async c=>await c.match(u.href)||fetch(e.request)));
});
