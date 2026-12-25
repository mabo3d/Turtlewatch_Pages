import {scanPageCount,extractScanPage} from './scan-adapter.js';
import {manualContext} from './manual.js';
import {importCommands,listImports} from './import.js';
import {MAX_ROWS} from './structured.js';
export const SCAN_VERSION='1.0.0-scan';
const ref=r=>({id:r.id,revision:r.revision});
const create=(kind,subjectId,payload,sourceRefs,newEntityId)=>({type:'createEntity',kind,subjectId,dataClass:'synthetic',payload,sourceRefs,newEntityId});
const revise=(r,payload,sourceRefs=r.sourceRefs)=>({type:'reviseEntity',kind:r.kind,subjectId:r.subjectId,dataClass:'synthetic',id:r.id,expectedEntityRevision:r.revision,payload,sourceRefs});
const halt=signal=>{if(signal?.aborted)throw new DOMException('Abgebrochen','AbortError');};
export async function scanContext(s,id){
 const [jobs,docs]=await Promise.all([s.entities(id,'synthetic','ScanJob'),s.entities(id,'synthetic','SourceDocument')]);
 return {jobs,documents:docs.filter(d=>['application/pdf','image/png','image/jpeg'].includes(d.payload.mimeType))};
}
export async function loadScan(s,id,jobId){
 const {jobs,documents}=await scanContext(s,id),job=jobs.find(j=>j.id===jobId),doc=documents.find(d=>d.id===job?.payload.documentId);
 if(!job||!doc)throw Error('Scanauftrag oder Original fehlt');
 const pages=(await s.entities(id,'synthetic','ScanPage')).filter(p=>p.payload.jobId===job.id).sort((a,b)=>a.payload.page-b.payload.page);
 return {job,doc,pages};
}
export async function startScan(s,id,documentId,expected,{countPages=scanPageCount,signal}={}){
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 const {jobs,documents}=await scanContext(s,id),doc=documents.find(d=>d.id===documentId);if(!doc)throw Error('Scanoriginal fehlt');
 const old=jobs.find(j=>j.payload.documentId===doc.id);if(old)return old;
 const data=await s.readDocument(id,doc.id);let pageCount;try{pageCount=await countPages(data.bytes,doc.payload.mimeType,signal);halt(signal);}finally{data.bytes.fill(0);}
 const jobId=crypto.randomUUID();
 return s.commit(create('ScanJob',id,{scanSchema:1,subjectId:id,jobId,documentId:doc.id,digest:doc.payload.digest,pageCount,adapterVersion:SCAN_VERSION,createdAt:new Date().toISOString(),status:'open',batchId:null},[ref(doc)],jobId),expected);
}
export async function checkpointPage(s,id,jobId,page,expected,{rotation=0,mode='auto',manualRows=1,signal,progress,extract=extractScanPage}={}){
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 const {job,doc,pages}=await loadScan(s,id,jobId);if(job.payload.status!=='open'||!Number.isInteger(page)||page<1||page>job.payload.pageCount)throw Error('Scanseite nicht verfügbar');
 const data=await s.readDocument(id,doc.id);let result;
 try{halt(signal);result=await extract(data.bytes,doc.payload.mimeType,page,{rotation,mode,manualRows,signal,progress});halt(signal);}finally{data.bytes.fill(0);}
 const existing=pages.find(p=>p.payload.page===page),pageId=existing?.id??crypto.randomUUID();
 const payload={scanSchema:1,subjectId:id,jobId:job.id,documentId:doc.id,pageId,...result};
 if(result.page!==page||result.rotation!==rotation||result.mode!==mode||result.manualRows!==manualRows)throw Error('Checkpoint widerspricht Seiteneinstellung');
 halt(signal);
 return s.commit(existing?revise(existing,payload):create('ScanPage',id,payload,[ref(job)],pageId),expected);
}
export async function finalizeScan(s,id,jobId,expected){
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 const {job,doc,pages}=await loadScan(s,id,jobId);
 if(job.payload.status==='staged'){const batch=(await listImports(s,id)).find(b=>b.id===job.payload.batchId);if(!batch)throw Error('Prüfbatch fehlt');return batch;}
 if(pages.length!==job.payload.pageCount)throw Error('Nicht alle Seiten gesichert – weiterverarbeiten oder manuell erfassen');
 const rows=pages.flatMap(page=>page.payload.candidates.map((c,index)=>({...c,source:{...c.source,checkpointId:page.id,checkpointRevision:page.revision,candidateIndex:index},checkpoint:ref(page)})));
 if(!rows.length||rows.length>MAX_ROWS)throw Error('Maximal '+MAX_ROWS+' Prüfkandidaten; Seiten vor Review erneut bearbeiten oder manuelle Erfassung verwenden');
 const context=await manualContext(s,id),defs=context.definitions.map(r=>r.payload.definition),batchId=crypto.randomUUID();
 const commands=importCommands(id,doc,{type:doc.payload.mimeType==='application/pdf'?'pdf':'image',options:{scanJobId:job.id},adapterVersion:SCAN_VERSION,rows},defs,batchId,[ref(job),...pages.map(ref)]);
 commands.push(revise(job,{...job.payload,status:'staged',batchId},[...job.sourceRefs,{id:batchId,revision:1}]));
 const records=await s.commitBatch(commands,expected);return records[0];
}
