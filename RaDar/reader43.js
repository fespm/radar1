// Leitura de tabelas rasterizadas. Reagrupar palavras de colunas distintas pela altura.
let pdfDraft=null,pdfRun=0;
function pdfWords43(data){
 const lines=[];
 for(const w of (data.words||[]).filter(w=>w.bbox&&w.text.trim()).sort((a,b)=>a.bbox.y0-b.bbox.y0)){
  const {x0,y0,y1}=w.bbox,mid=(y0+y1)/2;
  let line=lines.find(l=>Math.abs(mid-l.mid)<.55*Math.max(l.h,y1-y0));
  if(!line){line={mid,h:y1-y0,words:[]};lines.push(line)}
  line.words.push({x:x0,text:w.text});
 }
 return (lines.length?lines.sort((a,b)=>a.mid-b.mid).map(l=>l.words.sort((a,b)=>a.x-b.x).map(w=>w.text).join(' ')).join('\n'):data.text||'').replace(/[|¦]/g,' ').replace(/^\s*PRATELEIRA\s+I\b/gim,'PRATELEIRA 1').trim()
}
async function pdfRead43(page){
 const view=page.getViewport({scale:1}),scale=Math.min(4,Math.sqrt(4800000/(view.width*view.height)),3300/Math.max(view.width,view.height));
 const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
 canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 try{
  await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'white'}).promise;
  const worker=await radarVisualDeadline(radarOCR(),60000);
  let result=await radarVisualDeadline(worker.recognize(canvas,{tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'}),90000);
  let text=pdfWords43(result.data);
  if(!parsePlanogramRows(text).products.length){
   result=await radarVisualDeadline(worker.recognize(canvas,{tessedit_pageseg_mode:'11'}),90000);
   const alt=pdfWords43(result.data);if(parsePlanogramRows(alt).products.length||alt.length>text.length)text=alt;
  }
  return text;
 }finally{canvas.width=canvas.height=0}
}
function pdfReview43(){
 const draft=pdfDraft;if(!draft)return;
 const rows=mergeFacingRows(parsePlanogramRows(document.getElementById('pdfPasteText').value).products);
 const suspect=rows.filter(p=>!scanValid(p.ean));
 const el=document.getElementById('pdfSummary43');
 el.textContent=rows.length+(rows.length===1?' produto reconhecido':' produtos reconhecidos')+' · '+draft.pages+' pág. com OCR. '+(suspect.length?'Confira EAN ausente ou inválido nos códigos RD '+suspect.slice(0,10).map(x=>x.rd).join(', ')+'. ':'')+'Revise a tabela antes de importar.';
 el.hidden=false;
}
function pdfClear43(){
 pdfRun++;pdfDraft=null;document.getElementById('pdfSummary43').hidden=true;
 document.getElementById('pdfPasteText').value='';document.getElementById('pdfImportStatus').classList.add('hidden');
 document.getElementById('pdfImportFile').disabled=false;
}
async function pdfConfirm43(){
 const d=pdfDraft,mod=getActiveModule();if(!d||mod!==d.mod)return;
 const rows=mergeFacingRows(parsePlanogramRows(document.getElementById('pdfPasteText').value).products);
 if(!rows.length){showToast('Confira a tabela. Nenhum produto válido.');return}
 const replace=document.getElementById('pdfReplaceCheckbox').checked;
 if(replace&&mod.products.length&&!confirm('Substituir os '+mod.products.length+' produtos e seus lotes pelos '+rows.length+' itens revisados?'))return;
 preserve46(rows,d.all||[]);const n=importFacingProducts(rows,mod,replace,d.file,d.previews);
 if(!n){showToast('Nenhuma correspondência. Confira a opção de atualizar só frentes.');return}
 pdfDraft=null;document.getElementById('pdfSummary43').hidden=true;
 document.getElementById('pdfPasteText').value='';
 document.getElementById('pdfImportStatus').textContent=n+' produto(s) processado(s). Confira as frentes.';
 if(!await radarStoreModulePDF(mod,d.file))showToast('Produtos salvos. PDF original não guardado.');
}
const terms43={yeux:'olhos',oeil:'olhos',eyes:'olhos',eye:'olhos',ojos:'olhos',olho:'olhos',liftactive:'liftactiv',visage:'rosto',face:'rosto',facial:'rosto',corps:'corpo',body:'corpo',nuit:'noite',night:'noite',jour:'dia',day:'dia',lips:'labios',levres:'labios',cleansing:'limpeza',cleanser:'limpeza',nettoyant:'limpeza',eau:'agua',water:'agua',skin:'pele',peau:'pele',cream:'creme',crema:'creme',dry:'seca',seche:'seca',sensitive:'sensivel',sensible:'sensivel',spf:'fps',antiage:'antiidade',moisturizer:'hidratante',hydratant:'hidratante',hands:'maos',mains:'maos'};
function label43(text){return radarVisualText(text).split(' ').map(t=>terms43[t]||t).join(' ')}
let engine43=null,decoding43=false;
function readEAN43(c,photo){
 if(decoding43||!window.Worker)return Promise.resolve('');
 return new Promise(resolve=>{
  let timer;
  function done(s,failed=false){clearTimeout(timer);decoding43=false;if(engine43){engine43.onmessage=engine43.onerror=null;if(failed){engine43.terminate();engine43=null}}resolve(s)}
  try{
   decoding43=true;engine43 ||=new Worker('/ean43.js');
   engine43.onmessage=e=>done(e.data.find(scanValid)||'');engine43.onerror=()=>done('',true);
   timer=setTimeout(()=>done('',true),photo?5000:2200);
   const im=c.getContext('2d').getImageData(0,0,c.width,c.height);engine43.postMessage(im,[im.data.buffer]);
  }catch{done('',true)}
 })
}
