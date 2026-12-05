// Service worker mínimo: permite instalar el libro como app. No guarda nada en caché (así siempre se ve la versión nueva).
self.addEventListener('install',function(){self.skipWaiting();});
self.addEventListener('activate',function(e){e.waitUntil(self.clients.claim());});
self.addEventListener('fetch',function(e){
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request).catch(function(){return new Response('Sin conexión. Volvé a intentarlo cuando tengas internet.',{status:503,headers:{'content-type':'text/plain; charset=utf-8'}});}));
  }
});
