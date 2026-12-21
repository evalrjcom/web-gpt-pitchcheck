const CACHE='pitchcheck-v1.5.0';
const ASSETS=['./','./index.html','./styles.css','./app.js','./pitch.js','./vocal-pro.js','./loudness.js','./spectrum.js','./spectrum-ui.js','./audio-tools.js','./pitch-worker.js','./mic-worklet.js','./project-store.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('pitchcheck-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  // Keep shell and JS at one cached revision; updated SW installs atomically.
  if(e.request.mode==='navigate'){e.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(res=>res||fetch(e.request)));return}
  const url=new URL(e.request.url);if(!ASSETS.some(a=>new URL(a,self.registration.scope).href===url.href))return;
  e.respondWith(caches.open(CACHE).then(c=>c.match(e.request)).then(res=>res||fetch(e.request)));
});
