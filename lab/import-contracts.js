const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function validateImportEntity(r,prior){
 const p=r.payload,k=r.kind;if(!['ImportBatch','ExtractedLabRow'].includes(k)||!p.importSchema)return;
 assert(p.importSchema===1&&r.dataClass==='synthetic'&&r.environment==='synthetic'&&p.subjectId===r.subjectId,'Ungültiger Importvertrag');
 const refs=r.sourceRefs.map(x=>prior.find(y=>y.id===x.id&&y.revision===x.revision));
 const old=prior.findLast(x=>x.id===r.id);
 if(k==='ImportBatch'){
  const doc=refs.find(x=>x?.kind==='SourceDocument');
  assert(doc&&p.batchId===r.id&&p.documentId===doc.id&&p.digest===doc.payload.digest&&['csv','json','xlsx','pdf','image'].includes(p.format)&&['review','partial','completed'].includes(p.status)&&Number.isInteger(p.total)&&p.total>0&&p.total<=50&&Number.isInteger(p.committed)&&p.committed>=0&&p.committed<=p.total,'Ungültiger Importbatch');
  if(['pdf','image'].includes(p.format)){
   const job=refs.find(x=>x?.kind==='ScanJob'&&x.id===p.options?.scanJobId),pages=refs.filter(x=>x?.kind==='ScanPage');
   assert(job&&job.payload.documentId===doc.id&&job.payload.status==='open'&&pages.length===job.payload.pageCount&&new Set(pages.map(x=>x.payload.page)).size===pages.length&&pages.every(x=>x.payload.jobId===job.id)&&pages.reduce((n,x)=>n+x.payload.candidates.length,0)===p.total,'Unvollständige Scanquelle');
  }
  assert(p.status===(p.committed===0?'review':p.committed===p.total?'completed':'partial'),'Importstatus widersprüchlich');
  if(old)assert(['batchId','documentId','digest','format','total','options','adapterVersion','catalogVersion','createdAt'].every(k=>same(old.payload[k],p[k]))&&p.committed>=old.payload.committed,'Unveränderliche Importquelle');
 }else{
  const batch=refs.find(x=>x?.kind==='ImportBatch'&&x.payload.importSchema===1);
  assert(batch&&p.batchId===batch.id&&p.documentId===batch.payload.documentId&&p.rowId===r.id&&p.original&&p.extracted?.input&&p.extracted?.source&&Array.isArray(p.extracted.warnings)&&p.reviewInput&&['open','excluded','committed'].includes(p.status),'Ungültige Importzeile');
  if(['pdf','image'].includes(batch.payload.format)){
   const source=p.extracted.source,page=refs.find(x=>x?.kind==='ScanPage'&&x.id===source.checkpointId&&x.revision===source.checkpointRevision),candidate=page?.payload.candidates?.[source.candidateIndex];
   const {checkpointId,checkpointRevision,candidateIndex,...position}=source;
   assert(page&&page.payload.jobId===batch.payload.options.scanJobId&&candidate&&same(candidate.input,p.extracted.input)&&same(candidate.original,p.original)&&same(candidate.warnings,p.extracted.warnings)&&same(candidate.source,position),'Scanrohzeile weicht vom Seitencheckpoint ab');
   if(p.status==='committed')assert(p.reviewInput.originalReviewed===true&&typeof p.reviewInput.reviewLocation==='string'&&p.reviewInput.reviewLocation.trim()&&p.reviewInput.reviewLocation.length<=300,'Originalprüfung fehlt');
  }
  if(old)assert(['rowId','batchId','documentId','original','extracted','observationId','newSampleId'].every(k=>same(old.payload[k],p[k]))&&old.payload.status!=='committed','Unveränderliche Rohzeile');
  if(p.status==='committed'){
   const observation=refs.find(x=>x?.id===p.observationId);
   assert(observation?.kind==='LabObservation'&&observation.payload.provenance?.importRowId===r.id&&observation.subjectId===r.subjectId&&observation.payload.reviewStatus==='verified','Importzeile ohne bestätigte Messung');
  }
 }
}
