importScripts('/engine43.js');
ZXingWASM.prepareZXingModule({overrides:{locateFile:()=>self.location.origin+'/zxing_reader.wasm'}});
onmessage=async({data})=>{
 try{
  const results=await ZXingWASM.readBarcodes(data,{formats:['EAN13','EAN8','UPCA'],tryHarder:true,tryRotate:true,tryInvert:true,tryDownscale:true,maxNumberOfSymbols:4});
  const distance=r=>{const p=r.position;return Math.hypot((p.topLeft.x+p.bottomRight.x-data.width)/data.width,(p.topLeft.y+p.bottomRight.y-data.height)/data.height)};
  postMessage(results.filter(x=>x.isValid!==false).sort((a,b)=>distance(a)-distance(b)).map(x=>x.text.length===12?'0'+x.text:x.text));
 }catch{postMessage([])}
};
