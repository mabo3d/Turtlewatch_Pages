// Independent, user-reviewed documentary evidence. The target ID is deliberately
// logical (not a hard source ref), so a surviving source can replace a deleted one.
import {buildManualDraft,makeSample,eligibility} from './contracts.js';
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId=x=>typeof x==='string'&&uuid.test(x);
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
export function compatibleMeasurement(a,b){
 // No unverified normalization or date-only merging. The user must additionally
 // attest identical specimen identity; unknown collection time/date is blocked.
 return !!a.collectedAt&&!a.analyteId?.startsWith('UNKNOWN:')&&a.datePrecision!=='estimated'&&a.datePrecision!=='unknown'&&
 ['analyteId','mappingVersion','collectedAt','datePrecision','value','valueStatus','comparator','unit','unitStatus','rawUnit','method','sampleType','referenceValid','labFlag','referenceStatus'].every(k=>same(a[k],b[k]))&&
 same(a.reference,b.reference)&&a.unitStatus==='verified'&&
 (a.valueStatus==='numeric'||a.valueStatus==='qualitative'&&a.rawValue===b.rawValue);
}
export function evidencePayload(subjectId,target,doc,input,definitions,location,identityReason){
 assert(target?.kind==='LabObservation'&&target.subjectId===subjectId&&target.payload.reviewStatus==='verified'&&target.payload.labSchema===1,'Bestätigte Messung fehlt');
 assert(doc?.kind==='SourceDocument'&&doc.subjectId===subjectId,'Originalquelle fehlt');
 assert(text(location,300)&&text(identityReason,500),'Quellenposition und gesicherte Probenidentität erforderlich');
 const draft=buildManualDraft(subjectId,{...input,sourceDocumentId:doc.id,sampleId:null,correctionId:null,correctionReason:'',importRowId:null},definitions);
 assert(!draft.issues.some(i=>i.blockingScope==='commit')&&compatibleMeasurement(target.payload,draft.observation),'Abweichende oder ungeklärte Messung – keine Quellenverknüpfung');
 return {evidenceSchema:1,subjectId,observationId:target.id,targetRevision:target.revision,sampleId:target.payload.sampleId,documentId:doc.id,digest:doc.payload.digest,location,identityReason,rawInput:draft.rawInput,observation:draft.observation,issues:draft.issues};
}
export function validateEvidenceEntity(r,prior){
 const p=r.payload;assert(r.kind==='LabEvidence'&&r.revision===1&&r.dataClass==='synthetic'&&r.environment==='synthetic'&&p.evidenceSchema===1&&p.subjectId===r.subjectId&&validId(p.observationId)&&validId(p.sampleId)&&Number.isSafeInteger(p.targetRevision)&&p.targetRevision>0&&text(p.location,300)&&text(p.identityReason,500),'Ungültiger Quellenbeleg');
 const refs=r.sourceRefs.map(x=>prior.find(y=>y.id===x.id&&y.revision===x.revision)),doc=refs.find(x=>x?.kind==='SourceDocument'&&x.id===p.documentId);
 assert(doc&&doc.payload.digest===p.digest&&refs.every(x=>['SourceDocument','AnalyteDefinition'].includes(x?.kind))&&refs.filter(x=>x.kind==='SourceDocument').length===1,'Ungültige unabhängige Quelle');
 const local=refs.filter(x=>x.kind==='AnalyteDefinition').map(x=>x.payload.definition);
 const d=buildManualDraft(r.subjectId,p.rawInput,local);
 assert(p.rawInput.sourceDocumentId===doc.id&&p.rawInput.sampleId===null&&p.rawInput.correctionId===null&&!p.rawInput.importRowId&&same(d.observation,p.observation)&&same(d.issues,p.issues)&&!d.issues.some(x=>x.blockingScope==='commit')&&d.observation.unitStatus==='verified'&&!!d.observation.collectedAt,'Ungeprüfter Quellenbeleg');
 // Target may have been physically removed by a source deletion with re-anchoring.
 const target=prior.find(x=>x.id===p.observationId&&x.revision===p.targetRevision);
 if(target)assert(target.kind==='LabObservation'&&target.subjectId===r.subjectId&&target.payload.sampleId===p.sampleId&&compatibleMeasurement(target.payload,p.observation),'Widersprüchlicher Quellenbeleg');
}
export function retainedSample(old,evidence){
 const p=evidence.payload,draft={observation:p.observation,rawInput:p.rawInput};
 return {...makeSample(old.id,old.subjectId,draft),retainedFromRevision:old.revision};
}
export function retainedObservation(old,evidence,sample,recordedAt){
 const p=evidence.payload,sourceRefs=[{entityId:evidence.id,revision:evidence.revision,source:'retained-evidence'},{entityId:sample.id,revision:sample.revision,source:'retained-sample'}];
 const qualityIssues=p.issues.map((i,n)=>({...i,issueId:evidence.id+':'+n}));
 const o={...p.observation,labSchema:1,observationId:old.id,sampleId:sample.id,reviewStatus:'verified',confirmedAt:recordedAt,qualityIssues,sourceRefs,correctionReason:null,provenance:{type:'retained-evidence',actor:'user',fieldSource:'reviewed-transcription',evidenceId:evidence.id},retainedFromRevision:old.revision};
 o.eligibility=eligibility(o,qualityIssues);return o;
}
export function validateRetention(r,prior){
 const p=r.payload,refs=r.sourceRefs.map(x=>prior.find(y=>y.id===x.id&&y.revision===x.revision));
 const ev=refs.find(x=>x?.kind==='LabEvidence');
 assert(ev&&Number.isSafeInteger(p.retainedFromRevision)&&p.retainedFromRevision>0&&r.revision===p.retainedFromRevision+1&&r.previousRevision===null,'Ungültiger Lösch-Erhaltungsanker');
 if(r.kind==='LabSample'){
  assert(ev.payload.sampleId===r.id&&refs.length===1&&same(p,retainedSample({id:r.id,subjectId:r.subjectId,revision:p.retainedFromRevision},ev)),'Ungültige erhaltene Probe');return;
 }
 const sample=refs.find(x=>x?.kind==='LabSample');
 assert(r.kind==='LabObservation'&&ev.payload.observationId===r.id&&sample&&sample.id===ev.payload.sampleId&&sample.payload.collectedAt===ev.payload.observation.collectedAt&&sample.payload.datePrecision===ev.payload.observation.datePrecision&&refs.length===2&&same(p,retainedObservation({id:r.id,revision:p.retainedFromRevision},ev,sample,r.recordedAt)),'Ungültige erhaltene Messung');
}
