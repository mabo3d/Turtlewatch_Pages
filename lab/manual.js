import {BASE_CATALOG,createLocalDefinition} from './catalog.js';
import {buildManualDraft,makeSample,eligibility} from './contracts.js';
const ref=r=>({id:r.id,revision:r.revision});
const unique=refs=>[...new Map(refs.map(r=>[r.id+':'+r.revision,r])).values()];
const command=(kind,subjectId,payload,sourceRefs=[],newEntityId)=>({type:'createEntity',kind,subjectId,dataClass:'synthetic',payload,sourceRefs,...(newEntityId?{newEntityId}:{})});
const revise=(r,payload,sourceRefs=r.sourceRefs)=>({type:'reviseEntity',kind:r.kind,subjectId:r.subjectId,dataClass:'synthetic',id:r.id,expectedEntityRevision:r.revision,payload,sourceRefs});
const typed=(records)=>records.filter(r=>r.payload.labSchema===1);
async function list(session,subjectId,kind){return typed(await session.entities(subjectId,'synthetic',kind));}
export async function localDefinitions(session,subjectId){return (await list(session,subjectId,'AnalyteDefinition')).map(r=>r.payload.definition);}
export async function catalogFor(session,subjectId){return [...BASE_CATALOG,...await localDefinitions(session,subjectId)];}
export async function saveDefinition(session,subjectId,input,expectedRevision,existingId=null){
 const d=createLocalDefinition(input);
 let r;
 if(existingId){
   const old=(await list(session,subjectId,'AnalyteDefinition')).find(r=>r.id===existingId);
   if(!old)throw Error('Lokale Definition fehlt');
   d.analyteId=old.payload.definition.analyteId;d.version=String(old.revision+1);
   r=await session.commit(revise(old,{labSchema:1,definition:d}),expectedRevision);
 }else r=await session.commit(command('AnalyteDefinition',subjectId,{labSchema:1,definition:d},[],d.analyteId.slice(7)),expectedRevision);
 return r;
}
export async function queryObservations(session,subjectId,{environment='synthetic'}={}){
 if(environment!=='synthetic')throw Error('Reale Auswertung gesperrt');
 return (await list(session,subjectId,'LabObservation')).filter(r=>r.payload.reviewStatus==='verified').map(r=>({id:r.id,revision:r.revision,recordedAt:r.recordedAt,...structuredClone(r.payload),sourceRefs:structuredClone(r.payload.sourceRefs)}));
}
export async function manualContext(session,subjectId){
 const [drafts,samples,documents,definitions,observations]=await Promise.all([list(session,subjectId,'ManualLabDraft'),list(session,subjectId,'LabSample'),session.entities(subjectId,'synthetic','SourceDocument'),list(session,subjectId,'AnalyteDefinition'),queryObservations(session,subjectId)]);
 return {drafts:drafts.filter(r=>r.payload.status==='pending'),samples,documents,definitions,observations};
}
export function assess(draft,context){
 const o=draft.observation,i=draft.rawInput,issues=[];
 const sample=context.samples.find(s=>s.id===i.sampleId);
 if(i.sampleId&&(!sample||sample.payload.collectedAt!==o.collectedAt||sample.payload.datePrecision!==o.datePrecision))issues.push({code:'SAMPLE_MISMATCH',fields:['sampleId','rawDate'],scope:'measurement',blockingScope:'commit',status:'open',origin:'technical'});
 if(i.sourceDocumentId&&!context.documents.some(d=>d.id===i.sourceDocumentId))issues.push({code:'SOURCE_UNCONFIRMED',fields:['sourceDocumentId'],scope:'measurement',blockingScope:'commit',status:'open',origin:'technical'});
 const sameParam=context.observations.filter(x=>x.analyteId===o.analyteId);
 const sameSample=sameParam.filter(x=>i.sampleId&&x.sampleId===i.sampleId);
 const correction=context.observations.find(x=>x.id===i.correctionId);
 if(i.correctionId&&(!correction||!i.sampleId||correction.sampleId!==i.sampleId||correction.analyteId!==o.analyteId||!i.correctionReason.trim()))issues.push({code:'CORRECTION_UNCONFIRMED',fields:['correctionId','correctionReason'],scope:'measurement',blockingScope:'commit',status:'open',origin:'technical'});
 if(sameSample.some(x=>x.id!==i.correctionId)){
   const same=sameSample.some(x=>x.id!==i.correctionId&&x.rawValue===o.rawValue&&x.rawUnit===o.rawUnit&&x.comparator===o.comparator);
   issues.push({code:same?'DUPLICATE_CANDIDATE':'OBSERVATION_CONFLICT',fields:['sampleId','analyteId'],scope:'measurement',blockingScope:'commit',status:'open',origin:'technical'});
 }
 const sameDate=!i.sampleId&&!!o.collectedAt&&sameParam.some(x=>x.collectedAt?.slice(0,10)===o.collectedAt.slice(0,10));
 if(sameDate)issues.push({code:'DUPLICATE_CANDIDATE',fields:['sampleId','collectedAt'],scope:'measurement',blockingScope:'separate-sample-decision',status:'open',origin:'technical'});
 return {issues,sample,correction,sameDate};
}
export async function saveManualDraft(session,subjectId,input,expectedRevision,draftId=null,expectedDraftRevision=null){
 const context=await manualContext(session,subjectId),local=context.definitions.map(r=>r.payload.definition),draft=buildManualDraft(subjectId,input,local);
 const old=draftId?context.drafts.find(r=>r.id===draftId):null;
 if(draftId&&(!old||old.revision!==expectedDraftRevision))throw Error('Entwurfs-Revisionskonflikt');
 const checked=assess(draft,context);
 const definition=context.definitions.find(r=>r.payload.definition.analyteId===draft.localDefinitionId),document=context.documents.find(r=>r.id===draft.rawInput.sourceDocumentId);
 const sourceRefs=unique([definition,document,checked.sample].filter(Boolean).map(ref));
 const payload={...draft,issues:[...draft.issues,...checked.issues],observationId:draft.rawInput.correctionId??old?.payload.observationId??crypto.randomUUID(),newSampleId:old?.payload.newSampleId??crypto.randomUUID()};
 // An old correction target must never be reused after switching to a new measurement.
 if(!draft.rawInput.correctionId&&old?.payload.rawInput.correctionId)payload.observationId=crypto.randomUUID();
 return session.commit(old?revise(old,payload,sourceRefs):command('ManualLabDraft',subjectId,payload,sourceRefs),expectedRevision);
}
export async function commitManualDraft(session,subjectId,draftId,expectedDraftRevision,expectedRepositoryRevision,{confirmation,separateSample=false}={}){
 if(confirmation!=='BESTÄTIGEN')throw Error('Ausdrückliche Bestätigung erforderlich');
 const all=await list(session,subjectId,'ManualLabDraft'),r=all.find(x=>x.id===draftId);
 if(!r)throw Error('Entwurf fehlt');
 if(r.payload.status==='committed'){
   const historical=await session.entityHistory(subjectId,'synthetic',r.payload.observationId);
   const result=historical.find(x=>x.kind==='LabObservation'&&x.revision===r.payload.committedObservationRevision);
   if(!result)throw Error('Bestätigte Revision nicht vorhanden');return result;
 }
 if(r.revision!==expectedDraftRevision)throw Error('Veraltete Entwurfsvorschau');
 const context=await manualContext(session,subjectId),d=r.payload,check=assess(d,context);
 // A saved mapping is not silently remapped if the profile catalog changed.
 const definition=context.definitions.find(x=>x.payload.definition.analyteId===d.localDefinitionId);
 if(d.localDefinitionId&&(!definition||definition.payload.definition.version!==d.observation.mappingVersion))throw Error('Lokale Parameterdefinition geändert; Entwurf erneut prüfen');
 const issues=[...d.issues.filter(i=>!['SAMPLE_MISMATCH','SOURCE_UNCONFIRMED','CORRECTION_UNCONFIRMED','DUPLICATE_CANDIDATE','OBSERVATION_CONFLICT'].includes(i.code)),...check.issues];
 if(issues.some(i=>i.blockingScope==='commit'))throw Error('Bestätigung gesperrt: '+issues.filter(i=>i.blockingScope==='commit').map(i=>i.code).join(', '));
 if(check.sameDate&&!separateSample)throw Error('Gleichartige Messung am selben Tag: getrennte Probe ausdrücklich bestätigen');
 const doc=context.documents.find(x=>x.id===d.rawInput.sourceDocumentId),sampleId=check.sample?.id??d.newSampleId;
 const commands=[];
 if(!check.sample)commands.push(command('LabSample',subjectId,makeSample(sampleId,subjectId,d),doc?[ref(doc)]:[],sampleId));
 const sourceRefs=unique([ref(r),{id:sampleId,revision:check.sample?.revision??1},...r.sourceRefs,...(check.correction?[{id:check.correction.id,revision:check.correction.revision}]:[])]);
 const resolvedIssues=issues.map((i,n)=>({...i,issueId:r.id+':'+n,...(i.blockingScope==='separate-sample-decision'?{status:'resolved',decision:'separate-sample-confirmed'}:{})}));
 const o={...d.observation,labSchema:1,observationId:d.observationId,sampleId,reviewStatus:'verified',confirmedAt:new Date().toISOString(),qualityIssues:resolvedIssues,sourceRefs:sourceRefs.map(x=>({entityId:x.id,revision:x.revision,source:'manual-review'})),correctionReason:d.rawInput.correctionReason||null};
 o.eligibility=eligibility(o,resolvedIssues);
 const old=check.correction?{id:check.correction.id,revision:check.correction.revision,kind:'LabObservation',subjectId}:null;
 if(old)commands.push(revise(old,o,sourceRefs));else commands.push(command('LabObservation',subjectId,o,sourceRefs,o.observationId));
 commands.push(revise(r,{...d,status:'committed',committedObservationRevision:old?old.revision+1:1}));
 const result=await session.commitBatch(commands,expectedRepositoryRevision);
 return result.find(x=>x.kind==='LabObservation');
}
