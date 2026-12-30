/* O cache de fotos permanece ao atualizar a interface. */
const SHELL='radar-shell-v46-1', PHOTOS='radar-photos-v1';
const ASSETS=['/','/reader43.js?v=4.6.0','/text46.js?v=4.6.0','/engine43.js','/ean43.js','/zxing_reader.wasm','/radar-v3.js?v=4.6.0','/radar-logo.webp','/icon-192.png','/icon-512.png','/manifest.webmanifest','/zxing.min.js?v=0.21.3','/qrcode.js?v=1.4.4','/pdf.min.js?v=3.11.174','/pdf.worker.min.js?v=3.11.174'];
const own=self.location.origin;
const OCR='radar-ocr-v1';
const OCR_ASSETS=['/ocr/tesseract.min.js','/ocr/worker.min.js','/ocr/tesseract-core-lstm.wasm.js','/ocr/tesseract-core-lstm.wasm','/ocr/lang/por.traineddata.gz','/ocr/lang/eng.traineddata.gz'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const c=await caches.open(SHELL);
 await c.addAll(ASSETS.map(url=>new Request(url,{cache:'reload',credentials:'same-origin'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('radar-shell-')&&key!==SHELL)await caches.delete(key);
 await self.clients.claim();
})()));
const cacheGood=(r)=>r&&(r.ok||r.type==='opaque');
const photoRequest=(req,url)=>req.destination==='image'&&(url.protocol==='https:'||url.origin===own)&&(!url.pathname.startsWith('/api/')||url.pathname.startsWith('/api/foto/'));
async function photoFetch(req,keep){
 let cache,old;
 try{await Promise.race([(async()=>{cache=await caches.open(PHOTOS);old=await cache.match(req)})(),new Promise(r=>setTimeout(r,1200))])}catch{}
 if(old&&!(req.mode==='cors'&&old.type==='opaque'))return old;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),18000);
 let response;try{response=await fetch(req,{signal:ctl.signal})}finally{clearTimeout(timer)}
 if(cache&&response.ok&&/^image\//i.test(response.headers.get('Content-Type')||''))keep.waitUntil(cache.put(req,response.clone()).catch(()=>{}));
 return response;
}
async function navigation(req,keep){
 const cache=await caches.open(SHELL), stored=await cache.match('/');
 try{
  // A navegação tem preferência pela versão publicada. Se a rede estiver
  // lenta, a versão já instalada abre imediatamente após o limite.
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
  try{
   const res=await fetch(req,{signal:controller.signal});
   if(res.ok&&new URL(res.url).origin===own&&/text\/html/i.test(res.headers.get('content-type')||'')&&(!res.redirected||new URL(res.url).pathname==='/')){
    keep.waitUntil(cache.put('/',res.clone()).catch(()=>{}));
    return res;
   }
   // Não mascarar recusa de autenticação ou redirecionamento para login.
   if(res.redirected||[401,403].includes(res.status))return res;
   return stored||res;
  }finally{clearTimeout(timer)}
 }catch(e){return stored||new Response('RaDar ainda não foi preparado para uso offline.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}})}
}
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET')return;
 if(req.mode==='navigate'&&url.origin===own&&['/','/index.html'].includes(url.pathname)){
  event.respondWith(navigation(req,event));return;
 }
 if(url.origin===own&&ASSETS.includes(url.pathname+url.search)&&url.pathname!=='/'){
  event.respondWith((async()=>{const c=await caches.open(SHELL);return await c.match(url.pathname+url.search)||await fetch(req)})());return;
 }
 if(url.origin===own&&OCR_ASSETS.includes(url.pathname)){
  event.respondWith((async()=>{const c=await caches.open(OCR),old=await c.match(url.pathname);if(old)return old;const r=await fetch(req);if(r.ok)event.waitUntil(c.put(url.pathname,r.clone()).catch(()=>{}));return r})());return;
 }
 if((url.origin===own&&url.pathname.startsWith('/api/foto/'))||photoRequest(req,url)){
  event.respondWith(photoFetch(req,event));return;
 }
});
