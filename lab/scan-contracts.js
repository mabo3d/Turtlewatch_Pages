import {ROTATIONS} from './scan-geometry.js';
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const box=b=>b===null||Array.isArray(b)&&b.length===4&&b.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&b[0]<b[2]&&b[1]<b[3];
export function validateScanEntity(r,prior){
 if(!['ScanJob','ScanPage'].includes(r.kind))return;
 const p=r.payload,refs=r.sourceRefs.map(x=>prior.find(y=>y.id===x.id&&y.revision===x.revision)),old=prior.findLast(x=>x.id===r.id);
 assert(p.scanSchema===1&&p.subjectId===r.subjectId&&r.dataClass==='synthetic'&&r.environment==='synthetic','Ungültiger Scanvertrag');
 if(r.kind==='ScanJob'){
  const doc=refs.find(x=>x?.kind==='SourceDocument');
  assert(doc&&p.jobId===r.id&&p.documentId===doc.id&&p.digest===doc.payload.digest&&['application/pdf','image/png','image/jpeg'].includes(doc.payload.mimeType)&&Number.isSafeInteger(p.pageCount)&&p.pageCount>=1&&p.pageCount<=15&&['open','staged'].includes(p.status),'Ungültiger Scanauftrag');
  if(old)assert(old.payload.status==='open'&&['jobId','subjectId','documentId','digest','pageCount','adapterVersion','createdAt'].every(k=>same(old.payload[k],p[k])),'Scanauftrag unveränderlich');
  if(p.status==='staged')assert(refs.some(x=>x?.kind==='ImportBatch'&&x.id===p.batchId&&x.payload.options?.scanJobId===r.id),'Scanauftrag ohne Review-Batch');
  else assert(p.batchId===null,'Offener Scanauftrag mit Importbatch');
 }else{
  const job=refs.find(x=>x?.kind==='ScanJob');
  assert(job&&job.payload.status==='open'&&p.jobId===job.id&&p.documentId===job.payload.documentId&&p.pageId===r.id&&Number.isInteger(p.page)&&p.page>=1&&p.page<=job.payload.pageCount&&ROTATIONS.includes(p.rotation)&&['auto','ocr','manual'].includes(p.mode)&&['pdf-text','pdf-ocr','image-ocr','manual-fallback'].includes(p.method)&&Number.isInteger(p.manualRows)&&p.manualRows>=0&&p.manualRows<=10&&Array.isArray(p.lines)&&Array.isArray(p.candidates),'Ungültiger Seitencheckpoint');
  if(old)assert(old.payload.jobId===p.jobId&&old.payload.page===p.page&&old.payload.documentId===p.documentId,'Seitenidentität unveränderlich');
  for(const l of p.lines)assert(typeof l.text==='string'&&box(l.box)&&Array.isArray(l.words)&&l.words.every(w=>typeof w.text==='string'&&box(w.box)),'Ungültige Rohzeilenposition');
  for(const c of p.candidates)assert(c.input&&c.original&&Array.isArray(c.warnings)&&c.warnings.includes('ORIGINAL_REVIEW_REQUIRED')&&c.source?.page===p.page&&c.source.rotation===p.rotation&&c.source.coordinateSpace==='original-display-normalized-top-left'&&box(c.source.box)&&Object.values(c.source.fields??{}).every(f=>['word','line','page','none'].includes(f.precision)&&box(f.box)),'Ungültige Feldposition');
 }
}
