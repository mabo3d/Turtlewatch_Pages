import {CATALOG_VERSION,catalogMatches} from './catalog.js';
import {buildManualDraft,makeSample,eligibility} from './contracts.js';
import {manualContext,assess} from './manual.js';
import {ADAPTER_VERSION,MAX_ROWS,MAX_SELECTED} from './structured.js';
const ref=r=>({id:r.id,revision:r.revision});
const unique=refs=>[...new Map(refs.map(r=>[r.id+':'+r.revision,r])).values()];
const create=(kind,subjectId,payload,sourceRefs,newEntityId)=>({type:'createEntity',kind,subjectId,dataClass:'synthetic',payload,sourceRefs,newEntityId});
const revise=(r,payload)=>({type:'reviseEntity',kind:r.kind,subjectId:r.subjectId,dataClass:'synthetic',id:r.id,expectedEntityRevision:r.revision,payload,sourceRefs:r.sourceRefs});
const list=async(s,id,k)=>(await s.entities(id,'synthetic',k)).filter(r=>r.payload.importSchema===1);
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
export async function listImports(s,id){return list(s,id,'ImportBatch');}
export async function loadImport(s,id,batchId){
 const batch=(await listImports(s,id)).find(b=>b.id===batchId);
 if(!batch)throw Error('Importentwurf fehlt');
 const rows=(await list(s,id,'ExtractedLabRow')).filter(r=>r.payload.batchId===batchId);
 if(rows.length!==batch.payload.total||rows.filter(r=>r.payload.status==='committed').length!==batch.payload.committed)throw Error('Unvollständiger Importbestand');
 return {batch,rows};
}
function proposed(row,defs){
 const input=row.input,matches=catalogMatches(input.rawLabel,defs);
 return {...input,analyteId:matches.length===1?matches[0].analyteId:'',parameterConfirmed:false,unitConfirmed:false,datePrecision:'exact-day',valueMode:'auto',decimal:'auto',labFlag:'UNKNOWN'};
}
export function importCommands(id,doc,parsed,defs,batchId=crypto.randomUUID(),extraRefs=[]){
 const batch={importSchema:1,batchId,subjectId:id,documentId:doc.id,digest:doc.payload.digest,format:parsed.type,options:parsed.options,adapterVersion:parsed.adapterVersion??ADAPTER_VERSION,catalogVersion:CATALOG_VERSION,createdAt:new Date().toISOString(),status:'review',total:parsed.rows.length,committed:0};
 return [create('ImportBatch',id,batch,[ref(doc),...extraRefs],batchId),...parsed.rows.map(raw=>{
  const rowId=crypto.randomUUID(),{original,checkpoint,...extracted}=raw;
  const sourceRefs=[{id:batchId,revision:1},...(checkpoint?[checkpoint]:[])];
  return create('ExtractedLabRow',id,{importSchema:1,rowId,batchId,subjectId:id,documentId:doc.id,original,extracted,reviewInput:proposed(raw,defs),reviewMappingVersion:null,status:'open',observationId:crypto.randomUUID(),newSampleId:crypto.randomUUID()},sourceRefs,rowId);
 })];
}
export async function stageImport(s,id,parsed,expected){
 if(!parsed.rows.length||parsed.rows.length>MAX_ROWS)throw Error('Ungültige Importgröße');
 const digest=hex(await crypto.subtle.digest('SHA-256',parsed.bytes));
 const batches=await listImports(s,id);
 // Same bytes never silently create new measurements. Distinct file layout/range
 // processing is intentionally deferred rather than bypassing identity checks.
 const previous=batches.find(b=>b.payload.digest===digest);
 if(previous)return {batch:previous,duplicate:true};
 const context=await manualContext(s,id),defs=context.definitions.map(r=>r.payload.definition),batchId=crypto.randomUUID();
 const records=await s.addDocumentBatch(id,parsed,expected,doc=>importCommands(id,doc,parsed,defs,batchId));
 return {batch:records[1],duplicate:false};
}
function reviewDraft(row,input,context){
 const defs=context.definitions.map(r=>r.payload.definition);
 const d=buildManualDraft(row.subjectId,{...input,importRowId:row.id,sourceDocumentId:row.payload.documentId,correctionId:null},defs);
 const checked=assess(d,context);
 const issues=[...d.issues,...checked.issues];
 if(row.payload.extracted.warnings.some(w=>w.endsWith('FORMULA_MISSING'))&&!input.formulaReviewed)issues.push({code:'FORMULA_MISSING',blockingScope:'commit',fields:['rawValue'],status:'open',origin:'technical'});
 if(row.payload.extracted.warnings.some(w=>w.endsWith('FORMULA_CACHE'))&&!input.formulaReviewed)issues.push({code:'FORMULA_CACHE_UNCONFIRMED',blockingScope:'commit',fields:['rawValue'],status:'open',origin:'technical'});
 if(row.payload.extracted.source.coordinateSpace&&(!input.originalReviewed||typeof input.reviewLocation!=='string'||!input.reviewLocation.trim()||input.reviewLocation.length>300))issues.push({code:'ORIGINAL_REVIEW_REQUIRED',blockingScope:'commit',fields:['rawValue','reviewLocation'],status:'open',origin:'technical'});
 if(row.payload.reviewMappingVersion&&row.payload.reviewMappingVersion!==d.observation.mappingVersion)issues.push({code:'MAPPING_VERSION_CHANGED',blockingScope:'commit',fields:['analyteId'],status:'open',origin:'technical'});
 return {d,checked,issues};
}
export function previewRow(row,context,input=row.payload.reviewInput){return reviewDraft(row,input,context);}
export async function saveImportReview(s,id,batchId,batchRevision,changes,expected){
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 const {batch,rows}=await loadImport(s,id,batchId);if(batch.revision!==batchRevision)throw Error('Veraltete Importvorschau');
 const context=await manualContext(s,id),commands=[],seen=new Set();
 for(const change of changes){
  const row=rows.find(r=>r.id===change.id);
  if(!row||row.revision!==change.revision||row.payload.status==='committed'||seen.has(row.id))throw Error('Veraltete oder bestätigte Importzeile');
  seen.add(row.id);
  const review=reviewDraft(row,change.input,context);
  const input={...review.d.rawInput,formulaReviewed:change.input.formulaReviewed===true,separateSample:change.input.separateSample===true,...(row.payload.extracted.source.coordinateSpace?{originalReviewed:change.input.originalReviewed===true,reviewLocation:typeof change.input.reviewLocation==='string'?change.input.reviewLocation.slice(0,300):''}:{})};
  commands.push(revise(row,{...row.payload,reviewInput:input,reviewMappingVersion:review.d.observation.mappingVersion,status:change.excluded?'excluded':'open'}));
 }
 if(!commands.length)return batch;
 const result=await s.commitBatch([...commands,revise(batch,{...batch.payload})],expected);
 return result.at(-1);
}
export async function commitImport(s,id,batchId,batchRevision,selected,expected,confirmation){
 if(confirmation!=='BESTÄTIGEN'||!Array.isArray(selected)||!selected.length||selected.length>MAX_SELECTED||new Set(selected).size!==selected.length)throw Error('Ausdrückliche Teilauswahl (max. '+MAX_SELECTED+') bestätigen');
 const {batch,rows}=await loadImport(s,id,batchId),chosen=selected.map(x=>rows.find(r=>r.id===x));
 if(chosen.some(r=>!r))throw Error('Fremde Importzeile');
 if(chosen.every(r=>r.payload.status==='committed'))return chosen.map(r=>r.payload.observationId);
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 if(batch.revision!==batchRevision||chosen.some(r=>r.payload.status!=='open'))throw Error('Veraltete oder ausgeschlossene Auswahl');
 const context=await manualContext(s,id),commands=[];
 const doc=context.documents.find(r=>r.id===batch.payload.documentId);
 if(!doc)throw Error('Quelle fehlt');
 // Authenticate all source bytes on each confirmation, not only the manifest.
 const original=await s.readDocument(id,doc.id);original.bytes.fill(0);
 for(const row of chosen){
  const input=row.payload.reviewInput,{d,checked,issues}=reviewDraft(row,input,context);
  if(row.payload.reviewMappingVersion!==d.observation.mappingVersion||issues.some(i=>i.blockingScope==='commit')||checked.sameDate&&!input.separateSample)throw Error('Zeile '+row.id.slice(0,8)+' blockiert: '+issues.map(i=>i.code).join(', '));
  const definition=context.definitions.find(r=>r.payload.definition.analyteId===d.localDefinitionId);
  const sampleId=checked.sample?.id??row.payload.newSampleId,draftId=crypto.randomUUID();
  const draftRefs=unique([ref(row),ref(doc),...[definition,checked.sample].filter(Boolean).map(ref)]);
  const draft={...d,issues,observationId:row.payload.observationId,newSampleId:row.payload.newSampleId};
  commands.push(create('ManualLabDraft',id,draft,draftRefs,draftId));
  if(!checked.sample){const payload=makeSample(sampleId,id,d);commands.push(create('LabSample',id,payload,[ref(doc)],sampleId));context.samples.push({id:sampleId,revision:1,payload});}
  const sourceRefs=unique([{id:draftId,revision:1},{id:sampleId,revision:checked.sample?.revision??1},...draftRefs]);
  const resolved=issues.map((i,n)=>({...i,issueId:row.id+':'+n,...(i.blockingScope==='separate-sample-decision'?{status:'resolved',decision:'separate-sample-confirmed'}:{})}));
  const o={...d.observation,labSchema:1,observationId:row.payload.observationId,sampleId,reviewStatus:'verified',confirmedAt:new Date().toISOString(),qualityIssues:resolved,sourceRefs:sourceRefs.map(x=>({entityId:x.id,revision:x.revision,source:'import-review'})),correctionReason:null};
  o.eligibility=eligibility(o,resolved);
  commands.push(create('LabObservation',id,o,sourceRefs,o.observationId),{type:'reviseEntity',kind:'ManualLabDraft',subjectId:id,dataClass:'synthetic',id:draftId,expectedEntityRevision:1,payload:{...draft,status:'committed',committedObservationRevision:1},sourceRefs:draftRefs},{...revise(row,{...row.payload,status:'committed'}),sourceRefs:unique([...row.sourceRefs,{id:o.observationId,revision:1}])});
  context.observations.push({id:o.observationId,...o});
 }
 const committed=batch.payload.committed+chosen.length;
 commands.push(revise(batch,{...batch.payload,committed,status:committed===batch.payload.total?'completed':'partial'}));
 await s.commitBatch(commands,expected);return chosen.map(r=>r.payload.observationId);
}
