// Reconhecimento local. Um único OCR em andamento e uma sessão por captura.
const el46=id=>document.getElementById(id);
let lock46=false,docs46=[],job46=null,lastCode46=-Infinity,lastText46=-Infinity,pass46=0;
function reset46(){
 lock46=false;pass46=0;lastCode46=lastText46=-Infinity;
 el46('scanModal').classList.remove('found46');el46('radarVisualButton').hidden=true;
 radarVisualReset()
}
function start46(){
 docs46=radarVisualCatalog();
 radarOCR().catch(()=>scanOpened&&!lock46&&scanMode==='locate'&&scanMsg('OCR indisponível. Mostre o EAN ou digite o código.'));
 scanMsg('Centralize o nome e a quantidade no rótulo ou mostre o EAN.')
}
function found46(list,reason){
 if(!list.length||lock46||!scanOpened||scanMode!=='locate')return false;
 scanStop();lock46=true;
 radarVisualOptions=list;el46('scanModal').classList.add('found46');
 scanEl('Retry').hidden=true;el46('radarVisualButton').hidden=false;
 scanEl('Title').textContent=list.length===1?'Produto encontrado':'Confira a variante';
 scanEl('Total').textContent=reason+' · v'+RD_VERSION;
 const out=el46('radarVisualResults');
 out.innerHTML=list.map((x,i)=>`<article class="pick46"><div><span class="radar-location-photo">${renderProductMockupSvg(x.p,true)}</span><div><strong>${escapeHtml(radarTitle(x.p)||x.p.name)}</strong><small>RD ${escapeHtml(String(x.p.rd||'—'))} · EAN ${escapeHtml(String(x.p.ean||'—'))}</small></div></div><button type="button" onclick="confirm46(${i})">Confirmar e ver localização</button></article>`).join('');
 scanMsg('Leitura pausada. Confira o produto antes de confirmar.');scanFeedback(true);
 document.querySelector('#scanModal .scanCard').scrollTop=0;return true
}
function confirm46(i){
 const x=radarVisualOptions[i];if(!x||!lock46)return;
 radarLocated(normalizeRD(x.p.rd)||normalizeEAN(x.p.ean))
}
function next46(){
 if(!lock46)return;reset46();scanEl('Title').textContent='Identificar produto';scanEl('Input').value='';scanLast();scanStart()
}
function code46(code){
 if(lock46)return false;
 if(!docs46.length)docs46=radarVisualCatalog();
 const hit=docs46.filter(x=>sameEAN(x.p.ean,code)||normalizeRD(code)&&normalizeRD(x.p.rd)===normalizeRD(code));
 if(!hit.length){scanMsg('Código ausente nos módulos. Mostre o nome ou confira o cadastro.');return false}
 return found46(hit,'Código encontrado')
}
function match46(text,docs=docs46){
 const words=radarVisualTokens(text),vol=radarVisualVolumes(text);
 if(words.length<2)return [];
 const fps=radarVisualText(text).match(/\b(?:fps|spf)\s*(\d{1,3})\b/)?.[1];
 const rank=radarRankText(text,docs).filter(x=>{
  const factor=fps&&radarVisualText(x.name).match(/\b(?:fps|spf)\s*(\d{1,3})\b/)?.[1];
  if(factor&&fps!==factor)return false;
  if(words.includes('claro')&&x.tokens.includes('medio')&&!x.tokens.includes('claro'))return false;
  if(words.includes('medio')&&x.tokens.includes('claro')&&!x.tokens.includes('medio'))return false;
  return !x.badVolume&&x.textMatches.filter(t=>!/^\d/.test(t)).length>=2});
 if(!rank.length)return [];
 // Termos de linha adjacentes têm prioridade sobre palavras institucionais
 // frequentes nos rótulos. Compare apenas informações de fato lidas.
 const common=new Set(['agua','thermale','termal','laboratoire','dermatologique','paris','pele','sensivel']);
 const freq=new Map();for(const x of rank)for(const w of x.textMatches)freq.set(w,(freq.get(w)||0)+1);
 for(const x of rank){
  const focus=x.textMatches.filter(t=>!common.has(t)&&!/^\d/.test(t));
  const amount=x.volumeMatch?3:0;
  const weight=focus.reduce((n,t)=>n+1+Math.min(1.5,Math.log((rank.length+1)/freq.get(t))*.5),0);
  const line=words.some((t,i)=>i&&t.length>=5&&x.tokens.includes(t)&&x.tokens.includes(words[i-1])&&!common.has(t)&&!common.has(words[i-1]));
  x.evidence=weight+amount+(line?.55:0);
  x.usable=focus.length>=2||focus.length&&x.volumeMatch||x.textMatches.includes('thermale')&&x.volumeMatch;
 }
 const ok=rank.filter(x=>x.usable).sort((a,b)=>b.evidence-a.evidence||b.textScore-a.textScore);
 if(!ok.length)return [];
 const top=ok[0],similar=ok.filter(x=>x.evidence>=top.evidence*(vol.length?.80:.65)&&(!top.volumeMatch||x.volumeMatch));
 if(similar.length>6&&similar[5].evidence>=top.evidence*.92)return [];
 return similar.slice(0,6)
}
function read46(frame,id){
 if(job46||lock46)return;
 const valid=()=>scanOpened&&scanMode==='locate'&&!lock46&&id===scanSession;
 const task=(async()=>{
  try{
   const worker=await radarVisualDeadline(radarOCR(),25000);if(!valid())return;
   scanMsg('Lendo o rótulo…');
   const pass=pass46++%3;
   const input=pass===1?contrast46(frame):frame;
   const result=await radarVisualDeadline(worker.recognize(input,{tessedit_pageseg_mode:pass===2?'6':'11'}),12000);
   if(!valid())return;
   const text=result.data.text||'';
   const ean=[...text.matchAll(/\b(?:\d[ -]?){12}\d\b|\b\d{8}\b/g)].map(m=>m[0].replace(/\D/g,'')).find(e=>scanValid(e)&&docs46.some(x=>sameEAN(x.p.ean,e)));
   if(ean)return code46(ean);
   let hits=match46(text);
   if(!hits.length&&!scanStream&&pass===0){
    const retry=await radarVisualDeadline(worker.recognize(contrast46(frame),{tessedit_pageseg_mode:'11'}),12000);
    if(!valid())return;
    hits=match46(retry.data.text||'')
   }
   if(!found46(hits,'Rótulo lido'))scanMsg('Aproxime o nome e a quantidade ou mostre o EAN.')
  }catch(e){if(valid()){scanMsg('Não consegui ler o rótulo. Mostre o EAN ou digite o código.');if(e.message==='Tempo excedido'&&radarOCRWorker){radarOCRWorker.terminate().catch(()=>{});radarOCRWorker=radarOCRPromise=null}}}
 })();job46=task;return task.finally(()=>{frame.width=frame.height=0;job46=null})
}
function crop46(v,photo=false){
 const w=v.videoWidth||v.width,h=v.videoHeight||v.height,z=photo?1:scanDigitalZoom;
 const W=w*(photo?1:.9)/z,H=h*(photo?1:.78)/z,s=Math.min(1,(photo?1100:840)/Math.max(W,H));
 const c=document.createElement('canvas');c.width=Math.round(W*s);c.height=Math.round(H*s);
 c.getContext('2d',{willReadFrequently:true}).drawImage(v,(w-W)/2,(h-H)/2,W,H,0,0,c.width,c.height);return c
}
function tick46(video,detector,id){
 if(lock46||!video.videoWidth||video.readyState<2)return;
 const now=performance.now(),ean=now-lastCode46>260&&!decoding43,ocr=!job46&&now-lastText46>490;
 if(!ean&&!ocr)return;
 const c=crop46(video);
 if(ean){
  lastCode46=now;
  readEAN43(c,false).then(code=>{if(id===scanSession&&!lock46&&code)code46(code)});
  if(detector)detector.detect(c).then(h=>{const code=h.find(x=>scanValid(x.rawValue));if(code&&id===scanSession&&!lock46)code46(code.rawValue)}).catch(()=>{})
 }
 if(ocr){
  lastText46=now;
  const sm=document.createElement('canvas');sm.width=64;sm.height=64;const g=sm.getContext('2d');g.drawImage(c,0,0,64,64);
  const d=g.getImageData(0,0,64,64).data;let edges=0;
  for(let i=5;i<d.length;i+=4)if(Math.abs(d[i]-d[i-4])>16)edges++;
  if(edges>=14)read46(c,id)
 }
}

let draft46=null,run46=0;
function clean46(raw){
 return String(raw||'').replace(/^(?:PRAT\.?|PRATELElRA|PRATELE1RA|PRATELEIRA|SHELF)\s*[:#-]?\s*([0-9]{1,2})\s*$/gim,'PRATELEIRA $1')
 .replace(/^(\d{1,2})[ªºa.]?\s*PRATELEIRA\b/gim,'PRATELEIRA $1')
 .replace(/^(\d{1,3}[.)]?\s+\d{1,9})\s*\n\s*(\d{8,14}\s+[^\n]+)/gm,'$1 $2')
 .replace(/^(\d{1,3}[.)]?\s+\d{1,9}\s+\d{8,14})\s*\n\s*([A-Za-zÀ-ÿ])/gm,'$1 $2')
}
function preserve46(rows,all){
 const map=new Map(all.map(x=>[[x.shelf,x.pos,x.rd].join('/'),x]));
 for(const p of rows){const prev=map.get([p.shelf,p.pos,p.rd].join('/'));if(!prev||!samePlanogramSku(prev,p))continue;
 if(prev.pdfThumb)p.pdfThumb=prev.pdfThumb;
 if(!p.frentesOrigem&&prev.frentesOrigem){p.frentes=prev.frentes;p.frentesOrigem=prev.frentesOrigem}}
}
function clearDraft46(){
 run46++;draft46=null;el46('newPdf46').value='';el46('mode46').value='auto';el46('status46').textContent='';el46('drop46').hidden=el46('review46').hidden=true;el46('ed46').value='';
 document.querySelector('#moduleForm button[type=submit]').disabled=false
}
function review46(){
 if(!draft46)return [];
 const rows=mergeFacingRows(parsePlanogramRows(el46('ed46').value).products);preserve46(rows,draft46.rows);
 const count=rows.reduce((m,p)=>Math.max(m,p.shelf),0),missing=rows.filter(p=>!scanValid(p.ean));
 if(count&&draft46.last!==count){el46('modShelves').value=count;draft46.last=count}
 el46('summary46').textContent=rows.length?rows.length+' posições · até a prateleira '+count+(missing.length?' · confira o EAN dos códigos '+missing.slice(0,8).map(x=>x.rd).join(', '):''):'Nenhum item lido. Tente OCR ou edite a tabela acima.';
 document.querySelector('#moduleForm button[type=submit]').disabled=!rows.length;
 return rows
}
async function load46(){
 const file=el46('newPdf46').files[0];if(!file)return clearDraft46();
 const token=++run46,mode=el46('mode46').value,msg=el46('status46'),button=document.querySelector('#moduleForm button[type=submit]');
 draft46=null;button.disabled=true;el46('review46').hidden=true;el46('drop46').hidden=false;msg.textContent='Abrindo PDF…';
 if(!el46('modName').value.trim())el46('modName').value=file.name.replace(/\.pdf$/i,'').replace(/_/g,' ');
 let pdf,shelf=1,header=null,ocr=0,lines=[],rows=[],empty=[];
 try{
  const lib=await ensurePdfJs();pdf=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
  for(let n=1;n<=pdf.numPages;n++){
   if(token!==run46)return;
   const page=await pdf.getPage(n);if(token!==run46)return;
   msg.textContent='Lendo página '+n+' de '+pdf.numPages;
   let input={text:'',tableX:null};
   if(mode!=='image')try{input=pdfRowText(await page.getTextContent(),page)}catch(e){if(mode==='text')throw e}
   if(token!==run46)return;
   let parsed=parsePlanogramRows(input.text,shelf,header);
   const use=mode==='image'||mode==='auto'&&!parsed.products.length;
   if(use){
    msg.textContent='OCR · página '+n+' de '+pdf.numPages;ocr++;
    const text=await pdfRead43(page);if(token!==run46)return;
    if(text){input.text=text;parsed=parsePlanogramRows(text,shelf,header)}
   }
   lines.push(input.text);shelf=parsed.shelf;header=parsed.header;
   const part=mergeFacingRows(parsed.products);
   if(!part.length)empty.push(n);
   if(part.length&&!use)try{
    const visual=await collectPdfImagePlacements(page,lib,input.tableX),match=applyVisualFacings(part,visual);
    if(match.refs.length)await radarPdfThumbs(page,match.refs)
   }catch{}
   rows.push(...part);page.cleanup?.()
  }
  if(token!==run46)return;
  draft46={file,rows};el46('ed46').value=lines.join('\n').trim();el46('review46').hidden=false;
  msg.textContent=pdf.numPages+' pág. · '+ocr+' com OCR.'+(empty.length?' Sem produtos na(s) página(s) '+empty.join(', ')+'.':'');
  review46()
 }catch(e){if(token===run46)msg.textContent='Não foi possível ler este PDF. Confira o arquivo ou selecione outro.'}
 finally{if(pdf)await pdf.destroy().catch(()=>{})}
}
// Segunda tentativa para texto pequeno ou claro, sem identificar a silhueta.
function contrast46(src){
 const w=src.width,h=src.height,c=document.createElement('canvas');
 c.width=Math.min(760,Math.round(w*.8));c.height=Math.min(1320,Math.round(h*c.width/(w*.58)));
 const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(src,w*.21,0,w*.58,h,0,0,c.width,c.height);
 const data=g.getImageData(0,0,c.width,c.height),d=data.data;
 for(let i=0;i<d.length;i+=4){const v=Math.min(d[i],d[i+1],d[i+2]);d[i]=d[i+1]=d[i+2]=(v-193)*1.65+169}
 g.putImageData(data,0,0);return c
}
