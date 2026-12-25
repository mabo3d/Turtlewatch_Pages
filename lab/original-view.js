import {extractXlsx} from './xlsx.js';
const local=path=>new URL('../vendor/'+path,import.meta.url).href;
const maxPixels=4_000_000;
const size=(w,h)=>{if(!w||!h)throw Error('Ungültige Bildgröße');const scale=Math.min(1,Math.sqrt(maxPixels/(w*h)),2500/Math.max(w,h));return [Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale))];};
export async function showOriginal(bytes,doc,{page=1,signal}={}){
 const mime=doc.payload.mimeType,halt=()=>{if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');};halt();
 if(mime==='application/pdf'){
  const pdf=await import('../vendor/pdf/pdf.mjs');pdf.GlobalWorkerOptions.workerSrc=local('pdf/pdf.worker.mjs');halt();
  const task=pdf.getDocument({data:bytes.slice(),cMapUrl:local('pdf/cmaps/'),cMapPacked:true,standardFontDataUrl:local('pdf/standard_fonts/'),wasmUrl:local('pdf/wasm/'),iccUrl:local('pdf/iccs/'),enableXfa:false,useSystemFonts:false,disableFontFace:true,maxImageSize:maxPixels,isEvalSupported:false});
  const abort=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',abort,{once:true});
  try{const d=await task.promise;halt();if(d.numPages>15||page<1||page>d.numPages)throw Error('Seitenbereich nicht unterstützt (max. 15 Seiten)');
   const p=await d.getPage(page),v=p.getViewport({scale:2}),[w,h]=size(v.width,v.height),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
   await p.render({canvas,canvasContext:canvas.getContext('2d'),viewport:p.getViewport({scale:2*w/v.width})}).promise;halt();p.cleanup();return {node:canvas,caption:'Original-PDF · Seite '+page+' von '+d.numPages,pages:d.numPages};
  }finally{signal?.removeEventListener('abort',abort);await task.destroy().catch(()=>{});}
 }
 if(['image/png','image/jpeg'].includes(mime)){
  const url=URL.createObjectURL(new Blob([bytes],{type:mime}));try{const img=new Image();img.src=url;await img.decode();halt();const [w,h]=size(img.naturalWidth,img.naturalHeight),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(img,0,0,w,h);return {node:canvas,caption:'Originalbild · verkleinerte Darstellung',pages:1};}finally{URL.revokeObjectURL(url);}
 }
 const pre=document.createElement('pre');
 if(mime==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'){
  const parsed=extractXlsx(bytes);halt();pre.textContent=parsed.raw.map(s=>s.sheet+'\n'+s.rows.map(r=>r.number+' | '+r.cells.map(c=>c.text+(c.formula?' [Formelcache '+(c.cached?'vorhanden':'fehlt')+']':'')).join(' | ')).join('\n')).join('\n\n');
  if(pre.textContent.length>200000)throw Error('Tabellarische Originalansicht zu groß; kein abgeschnittener Inhalt als vollständiges Original');
  return {node:pre,caption:'Unveränderte Datei lokal gelesen · Zellansicht (keine Excel-Layoutdarstellung)',pages:1};
 }
 if(['text/csv','application/json'].includes(mime)){
  if(bytes.length>200000)throw Error('Textvorschau zu groß (max. 200 kB)');
  pre.textContent=new TextDecoder('utf-8',{fatal:true}).decode(bytes);return {node:pre,caption:'Originaltext · UTF-8',pages:1};
 }
 throw Error('Für diesen Dokumenttyp keine sichere Originalansicht verfügbar.');
}
