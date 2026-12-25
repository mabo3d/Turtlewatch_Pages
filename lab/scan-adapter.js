import {ocrCanvas} from './adapters.js';
import {recognizeLines} from './recognition.js';
import {ROTATIONS,originalBox,normalizeBox,unionBoxes,locateField} from './scan-geometry.js';
const local=path=>new URL('../vendor/'+path,import.meta.url).href;
const MAX_PIXELS=8_000_000;
const halt=signal=>{if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');};
const pdfMime='application/pdf';
const imageMime=['image/png','image/jpeg'];
const size=(w,h)=>{if(!w||!h)throw Error('Ungültige Bildgröße');const s=Math.min(1,Math.sqrt(MAX_PIXELS/(w*h)),3200/Math.max(w,h));return [Math.max(1,Math.floor(w*s)),Math.max(1,Math.floor(h*s))];};
const makeCanvas=(w,h)=>{const c=document.createElement('canvas');[c.width,c.height]=size(w,h);return c;};
async function withPdf(bytes,signal,fn){
 const pdf=await import('../vendor/pdf/pdf.mjs');halt(signal);pdf.GlobalWorkerOptions.workerSrc=local('pdf/pdf.worker.mjs');
 const task=pdf.getDocument({data:bytes.slice(),cMapUrl:local('pdf/cmaps/'),cMapPacked:true,standardFontDataUrl:local('pdf/standard_fonts/'),wasmUrl:local('pdf/wasm/'),iccUrl:local('pdf/iccs/'),enableXfa:false,useSystemFonts:false,disableFontFace:true,maxImageSize:MAX_PIXELS,isEvalSupported:false});
 const abort=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',abort,{once:true});
 try{const doc=await task.promise;halt(signal);if(doc.numPages>15)throw Error('Maximal 15 PDF-Seiten pro Testimport');return await fn(doc);}
 finally{signal?.removeEventListener('abort',abort);await task.destroy().catch(()=>{});}
}
export async function scanPageCount(bytes,mime,signal){
 if(mime===pdfMime)return withPdf(bytes,signal,doc=>doc.numPages);
 if(imageMime.includes(mime))return 1;throw Error('Nur PDF, PNG und JPEG für Befunderkennung');
}
export function rotateCanvas(base,rotation){
 if(!rotation)return base;
 const c=document.createElement('canvas'),swapped=rotation===90||rotation===270;c.width=swapped?base.height:base.width;c.height=swapped?base.width:base.height;
 const ctx=c.getContext('2d');ctx.translate(c.width/2,c.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(base,-base.width/2,-base.height/2);return c;
}
async function imageCanvas(bytes,mime){
 const url=URL.createObjectURL(new Blob([bytes],{type:mime}));try{const img=new Image();img.src=url;await img.decode();const c=makeCanvas(img.naturalWidth,img.naturalHeight),ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c;}finally{URL.revokeObjectURL(url);}
}
function ocrLines(result,c,rotation){
 const out=[];
 for(const block of result.blocks??[])for(const para of block.paragraphs??[])for(const line of para.lines??[]){
  const words=(line.words??[]).map(w=>({text:w.text??'',box:normalizeBox(w.bbox,c.width,c.height,rotation),confidence:Number.isFinite(w.confidence)?w.confidence:null}));
  const text=line.text?.trim()||words.map(w=>w.text).join(' ');if(!text.trim())continue;
  out.push({text,box:normalizeBox(line.bbox,c.width,c.height,rotation)??unionBoxes(words.map(w=>w.box)),words,confidence:Number.isFinite(line.confidence)?line.confidence:null});
 }
 if(!out.length&&result.text)for(const text of result.text.split(/\r?\n/).filter(t=>t.trim()))out.push({text,box:null,words:[],confidence:null});
 return out;
}
function pdfLines(content,viewport){
 const groups=[];
 for(const item of content.items){
  if(typeof item.str!=='string'||!item.str.trim()||!item.transform)continue;
  const [a,b,c,d,x,y]=item.transform,len=Math.hypot(a,b)||1,height=item.height||Math.hypot(c,d),width=item.width;
  const dx=a/len*width,dy=b/len*width,hlen=Math.hypot(c,d)||1,hx=c/hlen*height,hy=d/hlen*height;
  const points=[[x,y],[x+dx,y+dy],[x+hx,y+hy],[x+dx+hx,y+dy+hy]].map(p=>viewport.convertToViewportPoint(...p));
  const box=originalBox([Math.min(...points.map(p=>p[0]))/viewport.width,Math.min(...points.map(p=>p[1]))/viewport.height,Math.max(...points.map(p=>p[0]))/viewport.width,Math.max(...points.map(p=>p[1]))/viewport.height]);
  const baseline=viewport.convertToViewportPoint(x,y),key=baseline[1]/viewport.height;
  let row=groups.find(g=>Math.abs(g.key-key)<3/viewport.height);if(!row){row={key,parts:[]};groups.push(row);}row.parts.push({text:item.str,box,x:baseline[0]});
 }
 return groups.sort((a,b)=>a.key-b.key).map(g=>{
  const parts=g.parts.sort((a,b)=>a.x-b.x);return {text:parts.map(p=>p.text).join(' '),box:unionBoxes(parts.map(p=>p.box)),words:[],confidence:null};
 });
}
export function pageCandidates(lines,page,method,rotation,manualRows=1){
 const records=lines.map((l,i)=>({text:l.text,source:{type:method,page,line:i+1}})),out=[];
 for(const row of recognizeLines(records)){
  const line=lines[row.source.line-1];
  const input={rawLabel:row.rawLabel,rawValue:row.rawValue,rawUnit:row.rawUnit,rawReference:row.rawReference,rawDate:row.rawDate,rawFlag:row.rawFlag};
  const fields={};for(const [k,v] of Object.entries(input))fields[k]=k==='rawDate'&&v?{precision:'page',box:null}:locateField(v,line);
  out.push({input,source:{type:method,page,line:row.source.line,rotation,coordinateSpace:'original-display-normalized-top-left',box:line.box,fields,confidence:line.confidence},original:{text:line.text,words:line.words},warnings:[...row.issues,...(line.confidence!==null&&line.confidence<80?['OCR_LOW_CONFIDENCE']:[]),'ORIGINAL_REVIEW_REQUIRED']});
 }
 for(let i=0;i<manualRows;i++)out.push({input:{rawLabel:'',rawValue:'',rawUnit:'',rawDate:'',rawReference:'',rawFlag:''},source:{type:'manual-fallback',page,line:null,rotation,coordinateSpace:'original-display-normalized-top-left',box:null,fields:{},confidence:null},original:{text:'',words:[]},warnings:['MANUAL_FALLBACK','ORIGINAL_REVIEW_REQUIRED']});
 return out;
}
export async function extractScanPage(bytes,mime,page,{rotation=0,mode='auto',manualRows=1,signal,progress}={}){
 if(!ROTATIONS.includes(rotation)||!['auto','ocr','manual'].includes(mode)||!Number.isInteger(manualRows)||manualRows<0||manualRows>10||!Number.isInteger(page)||page<1||page>15)throw Error('Ungültige Seiteneinstellungen');
 halt(signal);let lines=[],method='manual-fallback';
 const doOCR=async(base,type)=>{
  const c=rotateCanvas(base,rotation);try{const r=await ocrCanvas(c,{signal,progress,positions:true});halt(signal);lines=ocrLines(r,c,rotation);method=type;}finally{c.width=c.height=1;if(base!==c)base.width=base.height=1;}
 };
 if(mode!=='manual'){
  if(mime===pdfMime)await withPdf(bytes,signal,async doc=>{
   if(page>doc.numPages)throw Error('PDF-Seite fehlt');
   const p=await doc.getPage(page);try{
    if(mode==='auto'&&rotation===0){lines=pdfLines(await p.getTextContent(),p.getViewport({scale:1}));method='pdf-text';}
    if(mode==='ocr'||rotation!==0||lines.map(l=>l.text).join('').trim().length<25||!recognizeLines(lines.map(l=>({text:l.text,source:{type:'pdf-text',page,line:1}}))).length){
     const v=p.getViewport({scale:2}),c=makeCanvas(v.width,v.height);
     try{await p.render({canvas:c,canvasContext:c.getContext('2d'),viewport:p.getViewport({scale:2*c.width/v.width})}).promise;halt(signal);await doOCR(c,'pdf-ocr');}finally{c.width=c.height=1;}
    }
   }finally{p.cleanup();}
  });
  else if(imageMime.includes(mime)&&page===1){const c=await imageCanvas(bytes,mime);try{halt(signal);await doOCR(c,'image-ocr');}finally{c.width=c.height=1;}}
  else throw Error('Seite oder Format nicht unterstützt');
 }
 halt(signal);const candidates=pageCandidates(lines,page,method,rotation,mode==='manual'?Math.max(1,manualRows):manualRows);
 // No silent truncation: oversize pages stay uncommitted; explicit manual fallback is available.
 if(JSON.stringify({lines,candidates}).length>50000)throw Error('Seiten-Rohdaten zu groß; Bereich als manuelle Quelle prüfen');
 return {page,rotation,mode,method,manualRows,lines,candidates};
}
