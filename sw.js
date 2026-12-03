/* Nemu service worker. Relative paths only, so it works under a GitHub Pages subpath. */
const V='nemu-v4',FILES=['./','index.html','style.css','app.js','manifest.webmanifest'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(V).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
e.waitUntil(self.registration.showNotification(d.title||'Nemu',{body:d.body||'Time to start. Two minutes is enough.',tag:d.id,data:{link:d.link||null}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const l=e.notification.data&&e.notification.data.link;
e.waitUntil(l?clients.openWindow(l):clients.matchAll({type:'window',includeUncontrolled:true}).then(w=>w.length?w[0].focus():clients.openWindow('./index.html')))});
