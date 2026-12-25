import {evidencePayload,compatibleMeasurement} from './evidence.js';
import {catalogFor,queryObservations} from './manual.js';
const ref=r=>({id:r.id,revision:r.revision});
const unique=rs=>[...new Map(rs.map(r=>[r.id+':'+r.revision,r])).values()];
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
export async function archiveContext(s,id){
 const [documents,observations,evidence,batches,definitions]=await Promise.all([
  s.entities(id,'synthetic','SourceDocument'),queryObservations(s,id),s.entities(id,'synthetic','LabEvidence'),s.entities(id,'synthetic','ImportBatch'),catalogFor(s,id)]);
 return {documents,observations,evidence,batches:batches.filter(b=>b.payload.importSchema===1),definitions};
}
export function filterObservations(rows,{analyteId='',from='',to='',search=''}={}){
 const q=search.trim().toLowerCase();
 return rows.filter(o=>(!analyteId||o.analyteId===analyteId)&&(!from||o.collectedAt&&o.collectedAt.slice(0,10)>=from)&&(!to||o.collectedAt&&o.collectedAt.slice(0,10)<=to)&&(!q||[o.rawLabel,o.rawValue,o.rawUnit,o.analyteId].some(v=>String(v??'').toLowerCase().includes(q))))
 .sort((a,b)=>(b.collectedAt??'').localeCompare(a.collectedAt??'')||a.analyteId.localeCompare(b.analyteId)||a.id.localeCompare(b.id));
}
async function graph(s,subjectId,roots){
 const done=new Map(),histories=new Map(),queue=[...roots];
 for(let i=0;i<queue.length;i++){
  const r=queue[i],key=r.id+':'+r.revision;if(done.has(key))continue;
  if(!histories.has(r.id))histories.set(r.id,await s.entityHistory(subjectId,'synthetic',r.id));
  const obj=histories.get(r.id).find(x=>x.revision===r.revision);
  if(!obj)throw Error('Quellenrevision fehlt');
  done.set(key,obj);queue.push(...(obj.sourceRefs??[]));
 }
 return [...done.values()];
}
export async function observationDetail(s,id,observationId){
 const history=(await s.entityHistory(id,'synthetic',observationId)).filter(r=>r.kind==='LabObservation'&&r.payload.labSchema===1);
 const current=history.at(-1);if(!current)throw Error('Messung fehlt');
 const active=await graph(s,id,[ref(current)]),all=await graph(s,id,history.map(ref)),evidence=(await s.entities(id,'synthetic','LabEvidence')).filter(r=>r.payload.observationId===observationId);
 return {current,history,activeDocuments:active.filter(r=>r.kind==='SourceDocument'),historicalDocuments:all.filter(r=>r.kind==='SourceDocument'),rows:all.filter(r=>r.kind==='ExtractedLabRow'),evidence:evidence.map(e=>({record:e,compatible:compatibleMeasurement(current.payload,e.payload.observation)})),retention:history[0].payload.retainedFromRevision??null};
}
export async function attachEvidence(s,id,observationId,expectedObservationRevision,documentId,input,{confirmation,location,identityReason,expectedRepositoryRevision}={}){
 if(confirmation!=='QUELLE BESTÄTIGEN')throw Error('Ausdrückliche Quellen- und Probenprüfung erforderlich');
 if(await s.revision()!==expectedRepositoryRevision)throw Error('Repository-Revisionskonflikt');
 const detail=await observationDetail(s,id,observationId),current=detail.current;
 if(current.revision!==expectedObservationRevision)throw Error('Messungsrevision geändert');
 const doc=(await s.entities(id,'synthetic','SourceDocument')).find(d=>d.id===documentId);if(!doc)throw Error('Originalquelle fehlt');
 const existing=detail.evidence.find(e=>e.record.payload.documentId===doc.id);
 if(existing){
  if(existing.compatible&&existing.record.payload.targetRevision===current.revision)return existing.record;
  throw Error('Quelle bereits geprüft, aber Revision oder Inhalt geändert');
 }
 if(detail.historicalDocuments.some(d=>d.payload.digest===doc.payload.digest)||detail.evidence.some(e=>e.record.payload.digest===doc.payload.digest))throw Error('Identische Datei ist kein unabhängiger Quellenbeleg');
 const raw=await s.readDocument(id,doc.id);raw.bytes.fill(0);
 const definitions=await s.entities(id,'synthetic','AnalyteDefinition'),local=definitions.filter(r=>r.payload.labSchema===1);
 const p=evidencePayload(id,current,doc,input,local.map(x=>x.payload.definition),location,identityReason);
 const def=local.find(x=>x.payload.definition.analyteId===p.observation.analyteId);
 const r=await s.commit({type:'createEntity',kind:'LabEvidence',dataClass:'synthetic',subjectId:id,payload:p,sourceRefs:unique([ref(doc),...(def?[ref(def)]:[])])},expectedRepositoryRevision);
 return r;
}
const allowed={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',csv:'text/csv',json:'application/json',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
export async function archiveFile(s,id,file,expected){
 if(!file||file.size<1||file.size>15*1024*1024)throw Error('Datei fehlt oder größer als 15 MiB');
 const ext=file.name.split('.').pop().toLowerCase();if(!Object.hasOwn(allowed,ext))throw Error('Nur PDF, PNG, JPEG, CSV, JSON, XLSX');
 const bytes=new Uint8Array(await file.arrayBuffer());try{
  if(ext==='pdf'&&new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-'||ext==='png'&&![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||['jpg','jpeg'].includes(ext)&&(bytes[0]!==255||bytes[1]!==216)||ext==='xlsx'&&(bytes[0]!==80||bytes[1]!==75))throw Error('Dateityp stimmt nicht mit Original überein');
  if(['csv','json'].includes(ext))new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const digest=hex(await crypto.subtle.digest('SHA-256',bytes));
  const existing=(await s.entities(id,'synthetic','SourceDocument')).find(d=>d.payload.digest===digest);
  if(existing)return {document:existing,duplicate:true};
  return {document:await s.addDocument(id,{name:file.name,mimeType:allowed[ext],bytes},expected),duplicate:false};
 }finally{bytes.fill(0);}
}
