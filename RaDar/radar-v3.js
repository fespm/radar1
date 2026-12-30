/* RaDar 3 — localização, transferência de etiquetas e dados locais. */
const RADAR_PHOTO_CACHE='radar-photos-v1';
const RADAR_STORE='radar_local_v3';
let radarIDB=null,radarWrites=Promise.resolve(),radarStorageFailure=false,radarStorageReady=false;
let radarOfflineRegistration=null,radarOfflineBusy=false,radarRegistrationPromise=null;
const radarCachePending=new Map();
function radarOpenDB(){
 if(radarIDB)return radarIDB;
 if(!window.indexedDB)return Promise.resolve(null);
 radarIDB=new Promise(resolve=>{
  let req;try{req=indexedDB.open(RADAR_STORE,2)}catch{return resolve(null)}
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('state'))req.result.createObjectStore('state');if(!req.result.objectStoreNames.contains('pdfs'))req.result.createObjectStore('pdfs')};
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();radarIDB=null};radarStorageReady=true;resolve(db)};
  req.onerror=req.onblocked=()=>resolve(null);
 });
 return radarIDB;
}
function radarClock(key){try{return JSON.parse(localStorage.getItem('radar-clock-'+key)||'null')}catch{return null}}
function radarLocalWrite(key,payload,storageKey,stamp){
 try{localStorage.setItem(storageKey,JSON.stringify(payload));localStorage.setItem('radar-clock-'+key,JSON.stringify({stamp,full:true}));return true}
 catch{return false}
}
async function radarRead(key){
 const database=await radarOpenDB();if(!database)return null;
 return new Promise(resolve=>{try{const req=database.transaction('state','readonly').objectStore('state').get(key);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>resolve(null)}catch{resolve(null)}});
}
function radarPersist(key,payload,storageKey){
 const stamp=Date.now(),serialized=JSON.stringify(payload),localOK=radarLocalWrite(key,payload,storageKey,stamp);
 // Snapshot independente da mutação do objeto durante uma transação assíncrona.
 radarWrites=radarWrites.catch(()=>{}).then(async()=>{
  const database=await radarOpenDB();
  if(!database){if(!localOK)radarStorageWarn();return false}
  try{await new Promise((resolve,reject)=>{
   const tx=database.transaction('state','readwrite');tx.objectStore('state').put({stamp,serialized},key);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('Armazenamento'));
  });radarStorageFailure=false;if(key==='scans'){scanSaved=true;if(scanOpened)scanLast()}return true}
  catch{if(!localOK)radarStorageWarn();return false}
 });
 return localOK||!!window.indexedDB;
}
function radarStorageWarn(){
 radarStorageFailure=true;
 try{showToast('Armazenamento cheio ou indisponível. Exporte um backup.')}catch{}
 if(typeof scanOpened!=='undefined'&&scanOpened){scanSaved=false;scanLast()}
}
async function radarRestoreState(){
 const [saved,scans]=await Promise.all([radarRead('app'),radarRead('scans')]);
 if(saved?.serialized&&saved.stamp>=(radarClock('app')?.stamp||0)){
  try{const data=JSON.parse(saved.serialized);if(Array.isArray(data.sections))db=radarInit(data)}catch{}
 }
 if(scans?.serialized&&scans.stamp>=(radarClock('scans')?.stamp||0)){
  try{const list=JSON.parse(scans.serialized);if(Array.isArray(list))scanList=[...new Set(list.filter(scanValid))]}catch{}
 }
}
function radarNetworkStatus(){
 return navigator.onLine===false?'Offline':navigator.serviceWorker?.controller?'Offline preparado':'Online';
}
async function radarRegisterOffline(){
 if(!('serviceWorker' in navigator)||!window.isSecureContext)return;
 if(radarRegistrationPromise)return radarRegistrationPromise;
 radarRegistrationPromise=(async()=>{try{
  radarOfflineRegistration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});
  navigator.serviceWorker.addEventListener('controllerchange',radarOfflineStatus);
  await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,12000))]);
  radarOfflineStatus();
 }catch(error){console.warn('RaDar offline:',error);radarRegistrationPromise=null}})();
 return radarRegistrationPromise;
}
function radarPhotoCacheURL(src){
 try{const u=new URL(src,location.origin);
  if(u.protocol==='https:'||u.origin===location.origin&&(u.pathname.startsWith('/api/foto/')||u.pathname.startsWith('/fotos/')))return u.href;
 }catch{}return '';
}
async function radarIsCached(src){try{const url=radarPhotoCacheURL(src);return !!url&&!!(await (await caches.open(RADAR_PHOTO_CACHE)).match(url))}catch{return false}}
function radarCachePhoto(src,validated=false){
 const url=radarPhotoCacheURL(src);if(!url||!window.caches)return Promise.resolve(false);
 if(radarCachePending.has(url))return radarCachePending.get(url);
 const task=(async()=>{
  try{
   const cache=await caches.open(RADAR_PHOTO_CACHE);const previous=await cache.match(url);if(previous&&previous.type!=='opaque')return true;
   if(navigator.onLine===false)return !!previous;
   // Apenas fotos já decodificadas ou verificadas podem ir ao cache.
   if(!validated&&!await imageDecodes(url))return false;
   const same=new URL(url).origin===location.origin;
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
   let r;
   try{try{r=await fetch(url,{mode:same?'same-origin':'cors',credentials:same?'same-origin':'omit',signal:ctl.signal})}
   catch(e){if(previous)return true;if(same||ctl.signal.aborted)throw e;r=await fetch(url,{mode:'no-cors',credentials:'omit',signal:ctl.signal})}}finally{clearTimeout(timer)}
   if(!r.ok&&r.type!=='opaque')return false;
   if(r.type!=='opaque'&&!/^image\//i.test(r.headers.get('Content-Type')||''))return false;
   await cache.put(url,r);
   return true;
  }catch{return false}
 })().finally(()=>radarCachePending.delete(url));
 radarCachePending.set(url,task);return task;
}
function radarDropCachedPhoto(src){try{const url=radarPhotoCacheURL(src);if(url)caches.open(RADAR_PHOTO_CACHE).then(c=>c.delete(url)).catch(()=>{})}catch{}}
async function radarOfflineStatus(){
 const el=document.getElementById('radarOfflineStatus');if(el)el.textContent=radarNetworkStatus();
 const status=document.getElementById('radarLocalStatus');if(!status)return;
 let count=0,estimate='';
 try{count=(await (await caches.open(RADAR_PHOTO_CACHE)).keys()).length}catch{}
 try{const s=await navigator.storage?.estimate?.();if(s?.usage!=null)estimate=' · '+(s.usage/1048576).toFixed(1)+' MB usados'}catch{}
 let ocrCount=0;try{const c=await caches.open(RADAR_OCR_CACHE);ocrCount=(await c.keys()).length}catch{}
 if(status.isConnected)status.textContent=(navigator.serviceWorker?.controller?'Aplicativo disponível offline':'Preparação offline ainda não confirmada')+' · '+count+' arquivos de foto · '+(ocrCount>=RADAR_OCR_ASSETS.length?'OCR preparado':'OCR não preparado')+estimate+(radarStorageFailure?' · armazenamento precisa de atenção':'');
}
async function radarPrepareOffline(){
 if(radarOfflineBusy)return;
 radarOfflineBusy=true;
 try{
  try{await navigator.storage?.persist?.()}catch{}
  await radarRegisterOffline();
  await radarWrites;
  if(navigator.onLine===false){showToast('Conecte-se para baixar as fotos que ainda faltam.');return}
  const items=getAllItemsFlat(),unique=[...new Set(items.map(({p})=>currentPhotoSource(p)).filter(v=>v&&!v.startsWith('data:')))];
  let ok=0;
  showToast('Guardando imagens disponíveis neste aparelho…');
  const ocrReady=await radarPrepareOCR((done,total)=>{const el=document.getElementById('radarLocalStatus');if(el)el.textContent='Leitor de embalagens: '+done+'/'+total+' arquivos'});
  for(const source of unique){
   for(const path of photoDeliveryPaths(source)){
    if(await radarIsCached(path)||await radarCachePhoto(path)){ok++;break}
   }
   const el=document.getElementById('radarLocalStatus');if(el)el.textContent='Fotos guardadas: '+ok+' / '+unique.length;
  }
  // A fila normal continua consultando os produtos sem imagem, em ritmo controlado.
  if(allowManualPhotoResume())startPhotos({products:items.map(x=>x.p)},'',true);
  showToast(ok+' fotos guardadas. '+(ocrReady?'Reconhecimento offline preparado.':'OCR ainda precisa de internet.'));
 }finally{radarOfflineBusy=false;radarOfflineStatus()}
}
window.addEventListener('online',radarOfflineStatus);window.addEventListener('offline',radarOfflineStatus);

/* Modo RaDar: consulta somente os cadastros locais. */
let radarQuery='',radarLocationMatches=[],radarRecent=[];
try{radarRecent=JSON.parse(localStorage.getItem('radar_recent_v3')||'[]').filter(v=>typeof v==='string').slice(0,8)}catch{}
function radarFold(value){return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()}
function radarFind(query){
 const q=String(query??'').trim();if(!q)return [];
 const digits=q.replace(/[\s.\-]/g,''),numeric=/^\d+$/.test(digits),all=getAllItemsFlat();
 if(numeric){
  const exact=all.filter(({p})=>normalizeRD(p.rd)===normalizeRD(digits)&&!!normalizeRD(digits)||sameEAN(p.ean,digits));
  if(exact.length)return exact;
  if(digits.length<3)return [];
  return all.filter(({p})=>String(normalizeRD(p.rd)).startsWith(digits)||String(normalizeEAN(p.ean)).startsWith(digits)).slice(0,60);
 }
 const words=radarFold(q).split(/\s+/).filter(Boolean);
 return all.filter(({p})=>words.every(w=>radarFold(p.name+' '+(p.fullName||'')).includes(w))).slice(0,60);
}
function radarRemember(code){
 const q=String(code||'').trim();if(!q)return;
 radarRecent=[q,...radarRecent.filter(x=>x!==q)].slice(0,8);
 try{localStorage.setItem('radar_recent_v3',JSON.stringify(radarRecent))}catch{}
}
function radarTab(){
 return `<section class="radar-hub">
  <div class="radar-hero"><div class="radar-hero-main"><img src="./radar-logo.webp" alt="" class="radar-hero-logo"><div><div class="radar-kicker">Localização de produtos</div><h1>Modo RaDar</h1><span style="font:500 12px system-ui;color:#c3ead5">v${window.RD_VERSION}</span></div><span id="radarOfflineStatus" class="radar-status">${radarNetworkStatus()}</span></div>
   <p>Descubra a seção, gôndola, prateleira e posição de cada produto.</p>
   <button class="radar-scan-button" onclick="scanOpen('locate')">${rdLineIcon('M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 8v8m3-8v8m4-8v8m3-8v8')}<span>Identificar produto</span></button>
   <small>O logo verde no menu também abre a câmera direto.</small>
  </div>
  <div class="radar-search-card"><label for="radarSearch">Localizar no planograma</label>
   <form class="radar-search-form" onsubmit="event.preventDefault();radarSearchSubmit()">
    <input id="radarSearch" type="search" value="${escapeHtml(radarQuery)}" placeholder="Código RD, EAN ou nome" autocomplete="off" enterkeyhint="search" oninput="radarSearchInput(this.value)">
    <button type="submit" aria-label="Pesquisar produto">${rdLineIcon('M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16m6 14 4 4')}</button>
   </form>
   <div id="radarLocations" aria-live="polite"></div>
  </div>
  <div class="radar-shortcuts"><button onclick="switchTab('etiquetas')">${rdLineIcon('M3 7h18M3 12h18M3 17h18')}Bipagem de etiquetas</button><button onclick="switchTab('planogramas')">${rdLineIcon('M3 4h18v16H3zM3 12h18M9 4v16m6-16v16')}Planogramas</button></div>
 </section>`;
}
function radarDrawLocations(){
 const out=document.getElementById('radarLocations');if(!out)return;
 const query=radarQuery.trim();
 radarLocationMatches=radarFind(query);
 if(!query){
  out.innerHTML=radarRecent.length?`<p class="radar-muted radar-recent-label">Buscas recentes</p><div class="radar-recent">${radarRecent.map((x,i)=>`<button onclick="radarRecentSelect(${i})">${escapeHtml(x)}</button>`).join('')}</div>`:'<p class="radar-muted">Pesquise pelo código, nome ou use a câmera.</p>';return;
 }
 if(!radarLocationMatches.length){out.innerHTML=`<div class="radar-empty"><strong>Produto não localizado</strong><p>O código informado ainda não consta nos planogramas deste aparelho. Confira o código ou pesquise pelo nome.</p><button onclick="switchTab('planogramas')">Ver planogramas</button></div>`;return}
 out.innerHTML=`<p class="radar-muted radar-found">${radarLocationMatches.length} ${radarLocationMatches.length===1?'local encontrado':'locais encontrados'}</p>`+radarLocationMatches.map(({p,sec,mod},i)=>`<article class="radar-location">
   <div class="radar-location-photo" data-photo-rd="${escapeHtml(String(p.rd))}" data-photo-product="${escapeHtml(p.id)}">${renderProductMockupSvg(p,true)}</div>
   <div class="radar-location-body"><h3>${escapeHtml(p.name)}</h3><small>RD ${escapeHtml(String(p.rd||'—'))} · EAN ${escapeHtml(String(p.ean||'—'))}</small>
   <p class="radar-location-path">${escapeHtml(sec.name)} <span>›</span> ${escapeHtml(mod.name)}</p>
   <div class="radar-location-grid"><div><span>Prateleira</span><strong>${escapeHtml(String(p.shelf||'—'))}</strong></div><div><span>Posição</span><strong>${escapeHtml(String(p.pos||'—'))}</strong></div><div><span>Frentes</span><strong>${productFacings(p)}</strong></div></div>
   <button onclick="radarGoLocation(${i})" class="radar-location-open">Abrir gôndola ${rdLineIcon('m9 5 7 7-7 7')}</button></div>
  </article>`).join('');
}
let radarSearchTimer=0;
function radarSearchInput(value){radarQuery=value;clearTimeout(radarSearchTimer);radarSearchTimer=setTimeout(()=>{if(currentTab==='radar')radarDrawLocations()},120)}
function radarSearchSubmit(){
 const q=(document.getElementById('radarSearch')?.value||radarQuery).trim();radarQuery=q;clearTimeout(radarSearchTimer);radarRemember(q);radarDrawLocations();
 if(radarLocationMatches.length===1){radarGoLocation(0);return}
 const p=radarLocationMatches.map(x=>x.p);if(p.length)startPhotos({products:p},p[0].rd);
}
function radarRecentSelect(i){const q=radarRecent[i];if(!q)return;radarQuery=q;const input=document.getElementById('radarSearch');if(input)input.value=q;radarSearchSubmit()}
function radarLocated(code){
 clearTimeout(radarSearchTimer);radarQuery=String(code);radarRemember(code);
 const exact=getAllItemsFlat().filter(({p})=>sameEAN(p.ean,code)||!!normalizeRD(code)&&normalizeRD(p.rd)===normalizeRD(code));
 if(exact.length&&!lock46)scanFeedback(true);
 scanClose();
 if(exact.length===1){const {p,sec,mod}=exact[0];openModule(sec.id,mod.id,p.id);showToast('Localizado · Prateleira '+p.shelf+' · Posição '+p.pos);return}
 if(currentTab!=='radar')switchTab('radar');
 const input=document.getElementById('radarSearch');if(input)input.value=code;
 radarDrawLocations();
 if(!exact.length){radarLocationMatches=[];document.getElementById('radarLocations').innerHTML='<p class="radar-muted">Código não encontrado nos planogramas deste aparelho.</p>'}
}
function radarGoLocation(i){
 const x=radarLocationMatches[i];if(!x)return;
 radarRemember(radarQuery);radarVibrate(true);openModule(x.sec.id,x.mod.id,x.p.id);
 showToast('Localizado · Prateleira '+x.p.shelf+' · Posição '+x.p.pos);
}
/* QR: payload literal da lista, sem metadados nem links. */
let radarQRChunks=[],radarQRIndex=0,radarQRSplit=false,radarQRCanSingle=true;
function radarQRText(list){return list.map(code=>code+',').join('\n')+(list.length?'\n':'')}
function radarQRMake(list){const q=qrcode(0,'M');q.addData(radarQRText(list),'Byte');q.make();return q}
function radarQRPartition(list,split=false){
 if(!list.length)return [];
 if(!split)try{radarQRMake(list);return [list.slice()]}catch{}
 // QR grande demais ou divisão voluntária para leitores com dificuldade.
 // Não cortar um EAN pelo meio. Cada parte é texto normal do Pricefy.
 const chunks=[];for(let i=0;i<list.length;i+=48)chunks.push(list.slice(i,i+48));return chunks;
}
function scanFinish(){
 const mode=scanMode;scanClose();if(mode==='bips'&&scanList.length)radarOpenQR();
}
function radarOpenQR(){
 if(!scanList.length){showToast('Bipe pelo menos um produto.');return}
 if(typeof qrcode!=='function'){showToast('Gerador QR indisponível. Use Copiar EANs ou TXT.');return}
 radarQRSplit=false;radarQRChunks=radarQRPartition(scanList,false);radarQRCanSingle=radarQRChunks.length===1;radarQRIndex=0;openModal('radarQRModal');radarPaintQR();
}
function radarPaintQR(){
 const list=radarQRChunks[radarQRIndex];if(!list)return;
 const qr=radarQRMake(list),canvas=document.getElementById('radarQRCanvas'),modules=qr.getModuleCount(),scale=Math.max(4,Math.floor(960/(modules+8))),size=(modules+8)*scale;
 canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000';
 for(let y=0;y<modules;y++)for(let x=0;x<modules;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
 document.getElementById('radarQRCount').textContent=radarQRChunks.length===1?list.length+' códigos em um QR Code':'Parte '+(radarQRIndex+1)+' de '+radarQRChunks.length+' · '+list.length+' códigos';
 document.getElementById('radarQRPrev').disabled=radarQRIndex===0;document.getElementById('radarQRNext').disabled=radarQRIndex===radarQRChunks.length-1;
 document.getElementById('radarQRNavigation').hidden=radarQRChunks.length===1;
 const split=document.getElementById('radarQRSplit');split.hidden=scanList.length<=48||!radarQRCanSingle;split.textContent=radarQRSplit?'Tentar QR único':'Dividir em partes menores';
 document.getElementById('radarQRInfo').textContent=radarQRChunks.length>1?'Bipe as partes em ordem no leitor 2D. Cada EAN continua com vírgula e quebra de linha.':'Aponte o leitor 2D do PC para o QR Code. Ele contém todos os EANs na ordem da bipagem.';
}
function radarQRStep(delta){radarQRIndex=Math.max(0,Math.min(radarQRChunks.length-1,radarQRIndex+delta));radarPaintQR()}
function radarQRToggleSplit(){if(!radarQRCanSingle)return;radarQRSplit=!radarQRSplit;radarQRChunks=radarQRPartition(scanList,radarQRSplit);radarQRIndex=0;radarPaintQR()}
function radarSaveQR(){
 const canvas=document.getElementById('radarQRCanvas');canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='RaDar-QR-'+(radarQRIndex+1)+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)},'image/png')
}
function radarCloseQR(){closeModal('radarQRModal')}

/* Inclui cópias legíveis do cache no backup, além do cadastro e bipagem. */
function radarBlobData(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)})}
async function radarBackupPhotos(){
 const photos=[];let unavailable=0;
 try{const cache=await caches.open(RADAR_PHOTO_CACHE);
  for(const req of await cache.keys()){
   const res=await cache.match(req);const type=res?.headers.get('Content-Type')||'';
   if(!res||res.type==='opaque'||!/^image\//i.test(type)){unavailable++;continue}
   const blob=await res.blob();if(!blob.size)continue;photos.push({url:req.url,data:await radarBlobData(blob)});
  }
 }catch{}
 return {photos,unavailable}
}
async function radarImportCachedPhotos(photos){
 let saved=0;if(!Array.isArray(photos)||!window.caches)return saved;
 try{const cache=await caches.open(RADAR_PHOTO_CACHE);
  for(const item of photos){
   const url=radarPhotoCacheURL(item?.url);if(!url||typeof item.data!=='string'||!/^data:image\/(webp|png|jpeg|avif);base64,/i.test(item.data))continue;
   try{const r=await fetch(item.data),blob=await r.blob();if(blob.size&&blob.size<=10*1024*1024){await cache.put(url,new Response(blob,{headers:{'Content-Type':blob.type}}));saved++}}catch{}
  }
 }catch{}
 return saved
}

/* PDF original, por módulo. O cadastro e as miniaturas ficam no estado normal. */
async function radarStoreModulePDF(mod,file){
 if(!mod||!file||!file.size)return false;
 const database=await radarOpenDB();if(!database)return false;
 const key=mod.localPdfKey||('pdf-'+(crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2)));
 try{
  await new Promise((resolve,reject)=>{
   const tx=database.transaction('pdfs','readwrite');
   tx.objectStore('pdfs').put({name:file.name||'planograma.pdf',blob:new Blob([file],{type:'application/pdf'})},key);
   tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('PDF'));
  });
  mod.localPdfKey=key;mod.localPdfName=file.name||'planograma.pdf';saveData();
  const button=document.getElementById('radarOpenLocalPDF');if(button&&getActiveModule()===mod){button.hidden=false;button.textContent='Abrir PDF guardado: '+mod.localPdfName}
  return true;
 }catch{return false}
}
async function radarGetModulePDF(key){
 const database=await radarOpenDB();if(!database||!key)return null;
 return new Promise(resolve=>{try{const req=database.transaction('pdfs','readonly').objectStore('pdfs').get(key);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>resolve(null)}catch{resolve(null)}});
}
async function radarOpenLocalPDF(){
 const mod=getActiveModule();if(!mod?.localPdfKey){showToast('Nenhum PDF guardado neste módulo.');return}
 const tab=window.open('about:blank','_blank');if(tab)try{tab.opener=null}catch{}
 const record=await radarGetModulePDF(mod.localPdfKey);
 if(!record?.blob){try{tab?.close()}catch{}showToast('PDF indisponível neste aparelho.');return}
 const url=URL.createObjectURL(record.blob);
 if(tab)tab.location.replace(url);else{const a=document.createElement('a');a.href=url;a.download=record.name;a.click()}
 setTimeout(()=>URL.revokeObjectURL(url),120000);
}
async function radarBackupPDFs(){
 const keys=[...new Set(db.sections.flatMap(sec=>sec.modules.map(mod=>mod.localPdfKey)).filter(Boolean))],out=[];
 for(const key of keys){const record=await radarGetModulePDF(key);if(record?.blob)try{out.push({key,name:record.name,data:await radarBlobData(record.blob)})}catch{}}
 return out;
}
async function radarImportPDFs(records){
 if(!Array.isArray(records))return;
 const database=await radarOpenDB();if(!database)return;
 const allowed=new Set(db.sections.flatMap(sec=>sec.modules.map(mod=>mod.localPdfKey)).filter(Boolean));
 for(const r of records){
  if(!allowed.has(r?.key)||typeof r.data!=='string'||!/^data:application\/pdf;base64,/i.test(r.data))continue;
  try{const b=await (await fetch(r.data)).blob();if(!b.size)continue;await new Promise((resolve,reject)=>{
   const tx=database.transaction('pdfs','readwrite');tx.objectStore('pdfs').put({name:String(r.name||'planograma.pdf'),blob:b},r.key);tx.oncomplete=resolve;tx.onerror=tx.onabort=reject;
  })}catch{}
 }
}

/* RaDar 4 — OCR local e comparação indicativa de embalagem.
   Nenhuma foto da câmera é enviada ao servidor. EAN continua sendo identidade exata. */
const RADAR_OCR_ASSETS=['/ocr/tesseract.min.js','/ocr/worker.min.js','/ocr/tesseract-core-lstm.wasm.js','/ocr/tesseract-core-lstm.wasm','/ocr/lang/por.traineddata.gz','/ocr/lang/eng.traineddata.gz'];
const RADAR_OCR_CACHE='radar-ocr-v1';
let radarVisualBusy=false,radarVisualGeneration=0,radarVisualOptions=[],radarOCRWorker=null,radarOCRPromise=null,radarOCRScript=null;
const prepared46=new WeakMap();
function radarVisualReset(){
 radarVisualGeneration++;radarVisualBusy=false;radarVisualOptions=[];
 const out=document.getElementById('radarVisualResults');if(out)out.replaceChildren();
 const button=document.getElementById('radarVisualButton');if(button)button.disabled=false;
}
async function radarPrepareOCR(progress=()=>{}){
 if(!window.caches)return false;
 try{const cache=await caches.open(RADAR_OCR_CACHE);let ok=0;
  for(const path of RADAR_OCR_ASSETS){
   const old=await cache.match(path);
   if(!old){const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
    try{const r=await fetch(path,{signal:ctl.signal,cache:'default'});if(!r.ok)throw Error('OCR');await cache.put(path,r)}finally{clearTimeout(timer)}}
   progress(++ok,RADAR_OCR_ASSETS.length);
  }return true;
 }catch{return false}
}
async function radarOCR(){
 if(radarOCRWorker)return radarOCRWorker;
 if(radarOCRPromise)return radarOCRPromise;
 radarOCRPromise=(async()=>{
  if(!window.Tesseract){
   if(!radarOCRScript)radarOCRScript=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='/ocr/tesseract.min.js';script.onload=resolve;script.onerror=()=>{script.remove();radarOCRScript=null;reject(Error('OCR indisponível'))};document.head.appendChild(script);
   });await radarOCRScript;
  }
  const worker=await window.Tesseract.createWorker('por+eng',1,{
   workerPath:'/ocr/worker.min.js',corePath:'/ocr/tesseract-core-lstm.wasm.js',langPath:'/ocr/lang',workerBlobURL:false,gzip:true,cachePath:'radar-ocr-v1',
   logger:m=>{if(radarVisualBusy&&scanOpened&&m.status==='recognizing text')scanMsg('Conferindo texto da embalagem · '+Math.round((m.progress||0)*100)+'%')}
  });
  await worker.setParameters({tessedit_pageseg_mode:window.Tesseract.PSM.SPARSE_TEXT});
  radarOCRWorker=worker;return worker;
 })().catch(error=>{radarOCRPromise=null;throw error});
 return radarOCRPromise;
}
function radarVisualDeadline(promise,ms){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tempo excedido')),ms)})]).finally(()=>clearTimeout(timer))}
function radarVisualText(s){return radarFold(s).replace(/(\d)\s*(ml|mg|mcg|kg|g|l)\b/g,'$1$2').replace(/[^a-z0-9]+/g,' ').trim()}
const radarVisualStop=new Set(['com','sem','para','por','dos','das','uma','uso','produto','pele','novo','nova','cont','contém','contendo','unidades','externo','the','and','de','da','do','em']);
const RADAR_PRODUCT_ALIASES={aven:'avene',clea:'cleanance',clean:'cleanance',cleanan:'cleanance',sab:'sabonete',bar:'barra',intens:'intense',hidrat:'hidratante',hidra:'hidratante',protet:'protetor',prot:'protetor',fac:'facial',sh:'shampoo',cond:'condicionador',cr:'creme',ser:'serum',loc:'locao',aux:'auxiliar',ant:'anti',spr:'spray'};
function radarVisualTokens(s){return [...new Set(radarVisualText(s).split(' ').map(t=>terms43[t]||RADAR_PRODUCT_ALIASES[t]||t).filter(t=>t.length>=3&&!radarVisualStop.has(t)))].slice(0,120)}
function radarVisualVolumes(s){return [...new Set(radarVisualText(s).match(/\b\d+(?:ml|mg|mcg|kg|g|l)\b/g)||[])]}
function radarTokenMatch(a,b){if(a===b)return 1;if(/^\d/.test(a)||/^\d/.test(b))return 0;if(Math.min(a.length,b.length)>=4&&(a.startsWith(b)||b.startsWith(a)))return .7;if(a.length===b.length&&a.length>=6&&[...a].filter((v,i)=>b[i]!==v).length===1)return .66;return 0}
function radarVisualCatalog(){
 const catalog=new Map();
 for(const x of getAllItemsFlat()){
  const rd=normalizeRD(x.p.rd),ean=normalizeEAN(x.p.ean),key=rd||ean;if(!key)continue;
  if(!catalog.has(key))catalog.set(key,{key,p:x.p,places:[x],name:radarTitle(x.p)+' '+(x.p.fullName||'')+' '+x.p.name});
  else catalog.get(key).places.push(x);
 }
 return [...catalog.values()];
}
function radarRankText(text,catalog){
 const tokens=radarVisualTokens(text),vol=radarVisualVolumes(text);
 let cached=prepared46.get(catalog);
 if(!cached){
 const freq=new Map(),docs=catalog.map(x=>({...x,tokens:radarVisualTokens(x.name),vol:radarVisualVolumes(x.name)}));
 for(const d of docs)for(const t of d.tokens)freq.set(t,(freq.get(t)||0)+1);
 cached={docs,freq};prepared46.set(catalog,cached)
 }
 const {docs,freq}=cached,wordScore=new Map();
 return docs.map(d=>{
  let raw=0,matches=[],total=0;
  for(const t of d.tokens){
   const weight=Math.log(1+docs.length/(1+(freq.get(t)||1)));total+=weight;
   if(!wordScore.has(t))wordScore.set(t,Math.max(0,...tokens.map(q=>radarTokenMatch(t,q))));const score=wordScore.get(t);
   if(score){raw+=score*weight;matches.push(t)}
  }
  const badVolume=vol.length&&d.vol.length&&!d.vol.some(v=>vol.includes(v));
  const volumeMatch=vol.some(v=>d.vol.includes(v));
  const score=raw/(Math.sqrt(Math.max(1,total)))*(volumeMatch?1.35:1)*(badVolume?.25:1);
  return {...d,textScore:score,textMatches:matches,badVolume,volumeMatch};
 }).sort((a,b)=>b.textScore-a.textScore);
}