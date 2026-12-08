'use strict';
// Release cache is scoped to this installation; never delete unrelated origin caches.
const scope = self.registration.scope;
const prefix = 'sole-trader-tax:' + scope + ':';
const release = '2026-12-08-filing1';
const CACHE_NAME = prefix + release;
const shell = ['index.html','styles.css','app.js','tax-engine.js','tax-ui.js','filing-core.js','filing-ui.js','filing.css','manifest.json'];
const urls = shell.map(x=>new URL(x,scope).href);
const home = new URL('index.html',scope).href;
self.addEventListener('install', event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(urls.map(u=>new Request(u,{cache:'reload'})))));
  // Do not force activation over an open old tab: keep each page's shell coherent.
});
self.addEventListener('activate', event=>{
  event.waitUntil((async()=>{
    for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==CACHE_NAME)await caches.delete(k);
    // The old app used this specific cache name, but it may be shared with another installation.
    // Leave it untouched; this worker never reads it.
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==new URL(scope).origin||!url.href.startsWith(scope))return;
  const isHome=req.mode==='navigate'&&(url.pathname===new URL(scope).pathname||url.pathname===new URL(home).pathname);
  const canonical=url.origin+url.pathname;
  if(!isHome&&!urls.includes(canonical))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    return (await cache.match(isHome?home:canonical))||fetch(req);
  })());
});
