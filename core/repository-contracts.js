import {validateWeightedEntity} from '../daily/weighted.js';
import {validateSimulationEntity} from '../simulation/store.js';
import {validateCalendarSettings} from '../calendar/settings.js';
import {validateContextEntity,CONTEXT_KINDS} from '../context/contracts.js';
import {validateTreatmentEntity,TREATMENT_KINDS} from '../treatment/contracts.js';
import {validateSymptomEntity,SYMPTOM_KINDS} from '../symptoms/contracts.js';
import {validateDailyEntity} from '../daily/contracts.js';
import {validateViewSettings} from './view-settings.js';
import {validateScanEntity} from '../lab/scan-contracts.js';
import {validateEvidenceEntity,validateRetention,compatibleMeasurement,retainedSample,retainedObservation} from '../lab/evidence.js';
import {validateImportEntity} from '../lab/import-contracts.js';
import {validateLabEntity} from '../lab/contracts.js';
// AP-02.01: a controlled synthetic namespace, independent of domain logic.
export const REPOSITORY_SCHEMA=1;
export const DATA_CLASSES=Object.freeze(['synthetic','simulation','forecast']);
// Technical storage types, not domain validation or clinical approval.
export const ENTITY_KINDS=Object.freeze(['DailyEntry','SymptomEpisode','SymptomCatalogEntry','SymptomObservation','DailyPriority','TreatmentInterval','TreatmentProduct','TreatmentIntake','TreatmentDraft','TreatmentTabletConfig','ContextEvent','ContextImport','ContextDraft','ImportBatch','ExtractedLabRow','LabSample','LabObservation','AnalyteDefinition','ManualLabDraft','LabEvidence','ScanJob','ScanPage','AnalysisResult','SimulationScenario','Forecast','ViewSettings','CalendarViewSettings','WeightedDayProposal','WeightedDayConfirmation']);
export const MAX_DOCUMENT_BYTES=15*1024*1024, CHUNK_BYTES=256*1024;
const MAX_PAYLOAD_BYTES=64*1024, MAX_STATE_BYTES=16*1024*1024;
const encoder=new TextEncoder();
function jsonValue(v,depth=0){
  if(depth>12)throw Error('Nutzdaten zu tief verschachtelt');
  if(v===null||typeof v==='boolean'||typeof v==='string'||(typeof v==='number'&&Number.isFinite(v)))return;
  if(Array.isArray(v)){for(let i=0;i<v.length;i++){if(!Object.hasOwn(v,i))throw Error('Lücken im Array');jsonValue(v[i],depth+1);}return;}
  if(v&&Object.getPrototypeOf(v)===Object.prototype){for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Ungültiger Schlüssel');jsonValue(x,depth+1);}return;}
  throw Error('Nur JSON-Nutzdaten erlaubt');
}
function payload(v){
  if(!v||Object.getPrototypeOf(v)!==Object.prototype)throw Error('Nutzdaten müssen ein Objekt sein');
  jsonValue(v);if(encoder.encode(JSON.stringify(v)).length>MAX_PAYLOAD_BYTES)throw Error('Nutzdaten zu groß');
  return structuredClone(v);
}
function sourceRefs(refs,records,subjectId,dataClass){
  if(!Array.isArray(refs)||refs.length>100)throw Error('Ungültige Quellenliste');
  const seen=new Set();
  for(const ref of refs){
    checkId(ref?.id);const key=ref.id+':'+ref.revision;
    if(Object.keys(ref).length!==2||!Number.isSafeInteger(ref.revision)||seen.has(key)||!records.some(r=>r.id===ref.id&&r.revision===ref.revision&&r.subjectId===subjectId&&r.dataClass===dataClass&&r.kind!=='Profile'))throw Error('Ungültige oder fremde Quellenrevision');
    seen.add(key);
  }
  return structuredClone(refs);
}
function documentManifest(v){
  if(!v||typeof v!=='object'||Object.keys(v).sort().join(',')!=='byteLength,chunkIds,digest,mimeType,name')throw Error('Ungültiges Dokumentmanifest');
  text(v.name,255);text(v.mimeType,100);
  if(!Number.isSafeInteger(v.byteLength)||v.byteLength<1||v.byteLength>MAX_DOCUMENT_BYTES||
    !/^[a-f0-9]{64}$/.test(v.digest)||!Array.isArray(v.chunkIds)||v.chunkIds.length!==Math.ceil(v.byteLength/CHUNK_BYTES)||new Set(v.chunkIds).size!==v.chunkIds.length)throw Error('Ungültiges Dokumentmanifest');
  v.chunkIds.forEach(checkId);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=()=>crypto.randomUUID();
const checkId=v=>{if(typeof v!=='string'||!uuid.test(v))throw Error('Ungültige technische ID');};
function text(v,max){if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Ungültiger Testtext');return v;}
function checkClass(v){if(!DATA_CLASSES.includes(v))throw Error('Nur synthetische Testbereiche sind freigegeben');}
function envelope(kind,subjectId,dataClass,payload,old=null){
  return {schemaVersion:REPOSITORY_SCHEMA,environment:'synthetic',origin:'test',kind,id:old?.id??id(),subjectId,dataClass,revision:(old?.revision??0)+1,previousRevision:old?.revision??null,recordedAt:new Date().toISOString(),payload};
}
export function emptyState(){return {schemaVersion:REPOSITORY_SCHEMA,environment:'synthetic',revision:0,records:[]};}
export function validateState(state){
  if(!state||![1,2].includes(state.schemaVersion)||state.environment!=='synthetic'||!Number.isSafeInteger(state.revision)||state.revision<0||!Array.isArray(state.records)||state.records.length>10000)throw Error('Ungültiger Repository-Zustand');
  const allowedState=state.schemaVersion===1?'environment,records,revision,schemaVersion':'environment,maintenanceEvents,records,removedRevisions,revision,schemaVersion';
  if(Object.keys(state).sort().join(',')!==allowedState)throw Error('Unbekannte Repository-Felder');
  const latest=new Map();const profiles=new Set(),prior=[],chunkIds=new Set();
  for(const r of state.records){
    checkId(r.id);checkId(r.subjectId);checkClass(r.dataClass);
    const allowedRecord='dataClass,environment,id,kind,origin,payload,previousRevision,recordedAt,revision,schemaVersion,'+(ENTITY_KINDS.includes(r.kind)?'sourceRefs,':'')+'subjectId';
    if(Object.keys(r).sort().join(',')!==allowedRecord)throw Error('Unbekannte Revisionsfelder');
    const prev=latest.get(r.id),retained=!prev&&state.schemaVersion===2&&['LabSample','LabObservation'].includes(r.kind)&&r.payload?.retainedFromRevision!==undefined;
    if(retained&&r.payload.retainedFromRevision>state.removedRevisions)throw Error('Erhaltungsrevision ohne Löschhistorie');
    if(r.schemaVersion!==1||r.origin!=='test'||r.environment!=='synthetic'||(!retained&&r.revision!==(prev?.revision??0)+1)||r.previousRevision!==(prev?.revision??null)||!Number.isFinite(Date.parse(r.recordedAt))||(prev&&(prev.kind!==r.kind||prev.subjectId!==r.subjectId||prev.dataClass!==r.dataClass)))throw Error('Ungültige Revision');
    if(r.kind==='Profile'){
      if(r.id!==r.subjectId||r.dataClass!=='synthetic'||Object.keys(r.payload??{}).join(',')!=='label'||typeof r.payload.label!=='string'||!r.payload.label.startsWith('FIKTIV: '))throw Error('Ungültiges Testprofil');
      text(r.payload.label,100);profiles.add(r.id);
    }else if(r.kind==='Probe'){
      if(!profiles.has(r.subjectId)||Object.keys(r.payload??{}).join(',')!=='value')throw Error('Profil oder Probe ungültig');text(r.payload.value,200);
     }else if(r.kind==='SourceDocument'){
      if(!profiles.has(r.subjectId)||r.dataClass!=='synthetic'||r.revision!==1)throw Error('Ungültiges Quelldokument');
      documentManifest(r.payload);
      for(const chunk of r.payload.chunkIds){if(chunkIds.has(chunk))throw Error('Doppelte Chunk-ID');chunkIds.add(chunk);}
    }else if(ENTITY_KINDS.includes(r.kind)){
      if(!profiles.has(r.subjectId)||!Array.isArray(r.sourceRefs))throw Error('Ungültige Entität');
      payload(r.payload);sourceRefs(r.sourceRefs,prior,r.subjectId,r.dataClass);if(retained)validateRetention(r,prior);else {if(r.payload.retainedFromRevision!==undefined)throw Error('Erhaltungsanker nur am Beginn der Kette');validateLabEntity(r,prior);}validateImportEntity(r,prior);if(r.kind==='LabEvidence')validateEvidenceEntity(r,prior);validateScanEntity(r,prior);validateViewSettings(r,prior);validateDailyEntity(r,prior);validateSymptomEntity(r,prior);validateTreatmentEntity(r,prior);validateContextEntity(r,prior);validateCalendarSettings(r,prior);validateWeightedEntity(r,prior);validateSimulationEntity(r);
    }else throw Error('Datentyp noch nicht implementiert');
    latest.set(r.id,r);prior.push(r);
  }
  if(encoder.encode(JSON.stringify(state)).length>MAX_STATE_BYTES)throw Error('Test-Repository zu groß');
  if(state.schemaVersion===1){if(state.revision!==state.records.length)throw Error('Repository-Revisionsanzahl ungültig');}
  else if(!Number.isSafeInteger(state.removedRevisions)||state.removedRevisions<0||!Number.isSafeInteger(state.maintenanceEvents)||state.maintenanceEvents<1||state.revision!==state.records.length+state.removedRevisions+state.maintenanceEvents)throw Error('Ungültiger Wartungsstand');
  return state;
}
export function applyCommand(state,cmd){
  validateState(state);
  if(!cmd||typeof cmd!=='object')throw Error('Ungültiger Auftrag');
  let record;
  if(cmd.type==='createProfile'){
    const subjectId=id();record=envelope('Profile',subjectId,'synthetic',{label:'FIKTIV: '+text(cmd.label,91)});record.id=subjectId;
   }else if(cmd.type==='reviseProfile'){
    checkId(cmd.subjectId);const old=state.records.findLast(r=>r.id===cmd.subjectId);
    if(!old||old.kind!=='Profile'||old.revision!==cmd.expectedEntityRevision)throw Error('Profil-Revisionskonflikt');
    record=envelope('Profile',old.id,'synthetic',{label:'FIKTIV: '+text(cmd.label,91)},old);
  }else if(cmd.type==='createDocument'){
    checkId(cmd.subjectId);documentManifest(cmd.manifest);
    record=envelope('SourceDocument',cmd.subjectId,'synthetic',structuredClone(cmd.manifest));
    // The persistent adapter only accepts this internal command from addDocument().
    checkId(cmd.documentId);record.id=cmd.documentId;
  }else if(cmd.type==='createEntity'||cmd.type==='reviseEntity'){
    checkId(cmd.subjectId);checkClass(cmd.dataClass);
    if(!ENTITY_KINDS.includes(cmd.kind))throw Error('Unbekannter technischer Entitätstyp');
    if(!state.records.some(r=>r.kind==='Profile'&&r.id===cmd.subjectId))throw Error('Testprofil nicht vorhanden');
    let old=null;
    if(cmd.type==='reviseEntity'){
      checkId(cmd.id);old=state.records.findLast(r=>r.id===cmd.id);
      if(!old||old.kind!==cmd.kind||old.subjectId!==cmd.subjectId||old.dataClass!==cmd.dataClass||old.revision!==cmd.expectedEntityRevision)throw Error('Entitäts-/Profil-/Revisionskonflikt');
    }
    record=envelope(cmd.kind,cmd.subjectId,cmd.dataClass,payload(cmd.payload),old);
    record.sourceRefs=sourceRefs(cmd.sourceRefs??[],state.records,cmd.subjectId,cmd.dataClass);
    if(record.payload.retainedFromRevision!==undefined)throw Error('Erhaltungsanker nur durch kontrollierte Löschung');
    if(cmd.kind==='ScanJob'&&!old&&state.records.some(x=>x.kind==='ScanJob'&&x.subjectId===cmd.subjectId&&x.payload.documentId===record.payload.documentId))throw Error('Scanauftrag existiert bereits');
    if(cmd.kind==='ScanPage'){const p=record.payload,job=state.records.findLast(x=>x.id===p.jobId);if(job?.kind!=='ScanJob'||job.payload.status!=='open'||state.records.some(x=>x.kind==='ScanPage'&&x.payload.jobId===p.jobId&&x.payload.page===p.page&&x.id!==record.id))throw Error('Seitencheckpoint nicht verfügbar');}
    if(cmd.kind==='LabEvidence'){const p=record.payload,target=state.records.findLast(x=>x.id===p.observationId);if(old||!target||target.kind!=='LabObservation'||target.subjectId!==cmd.subjectId||target.revision!==p.targetRevision||target.payload.sampleId!==p.sampleId||!compatibleMeasurement(target.payload,p.observation))throw Error('Quellenbezug oder Messungsrevision geändert');}
    if(CONTEXT_KINDS.includes(cmd.kind)&&record.payload.contextSchema!==1)throw Error('Versionierter Kontextvertrag erforderlich');
    if(TREATMENT_KINDS.includes(cmd.kind)&&record.payload.treatmentSchema!==1)throw Error('Versionierter Therapievertrag erforderlich');
    if(SYMPTOM_KINDS.includes(cmd.kind)&&record.payload.symptomSchema!==1)throw Error('Versionierter Symptomvertrag erforderlich');
    if(cmd.kind==='DailyEntry'&&record.payload.dailySchema!==1)throw Error('Versionierter Tagesvertrag erforderlich');
    if(cmd.kind==='ViewSettings'&&record.payload.settingsSchema!==1)throw Error('Versionierter Einstellungsvertrag erforderlich');
    if(old?.payload.importSchema&&record.payload.importSchema!==1)throw Error('Versionierter Importvertrag erforderlich');
    if(old?.payload.simulationSchema)throw Error('Gespeicherte Simulationsläufe sind unveränderlich');
    if(cmd.type==='createEntity'&&cmd.newEntityId!==undefined){checkId(cmd.newEntityId);if(state.records.some(r=>r.id===cmd.newEntityId))throw Error('Entitäts-ID existiert bereits');record.id=cmd.newEntityId;}
    if(['LabSample','LabObservation','AnalyteDefinition','ManualLabDraft'].includes(cmd.kind)&&record.payload.labSchema!==1)throw Error('Versionierter Laborvertrag erforderlich');
  }else if(cmd.type==='createProbe'){
    checkId(cmd.subjectId);checkClass(cmd.dataClass);
    if(!state.records.some(r=>r.kind==='Profile'&&r.id===cmd.subjectId))throw Error('Testprofil nicht vorhanden');
    record=envelope('Probe',cmd.subjectId,cmd.dataClass,{value:text(cmd.value,200)});
  }else if(cmd.type==='reviseProbe'){
    checkId(cmd.subjectId);checkId(cmd.id);checkClass(cmd.dataClass);
    const old=state.records.findLast(r=>r.id===cmd.id);
    if(!old||old.kind!=='Probe'||old.subjectId!==cmd.subjectId||old.dataClass!==cmd.dataClass||old.revision!==cmd.expectedEntityRevision)throw Error('Entitäts-/Profil-/Revisionskonflikt');
    record=envelope('Probe',old.subjectId,old.dataClass,{value:text(cmd.value,200)},old);
  }else throw Error('Auftrag nicht zulässig');
  const next={...state,revision:state.revision+1,records:[...state.records,record]};validateState(next);
  return {state:next,record};
}
export function selectProfiles(state){validateState(state);const latest=new Map();for(const r of state.records)if(r.kind==='Profile')latest.set(r.id,r);return [...latest.values()].map(r=>structuredClone(r));}
export function selectProbes(state,subjectId,dataClass){
  validateState(state);checkId(subjectId);checkClass(dataClass);
  const latest=new Map();for(const r of state.records)if(r.kind==='Probe'&&r.subjectId===subjectId&&r.dataClass===dataClass)latest.set(r.id,r);
  return [...latest.values()].map(r=>structuredClone(r));
}
export function selectHistory(state,subjectId,dataClass,entityId){
  validateState(state);checkId(subjectId);checkClass(dataClass);checkId(entityId);
  return state.records.filter(r=>r.kind==='Probe'&&r.subjectId===subjectId&&r.dataClass===dataClass&&r.id===entityId).map(r=>structuredClone(r));
}

export function selectEntities(state,subjectId,dataClass,kind){
  validateState(state);checkId(subjectId);checkClass(dataClass);
  if(!ENTITY_KINDS.includes(kind)&&kind!=='SourceDocument')throw Error('Unbekannter technischer Entitätstyp');
  const latest=new Map();for(const r of state.records)if(r.subjectId===subjectId&&r.dataClass===dataClass&&r.kind===kind)latest.set(r.id,r);
  return [...latest.values()].map(r=>structuredClone(r));
}
export function entityHistory(state,subjectId,dataClass,entityId){
  validateState(state);checkId(subjectId);checkClass(dataClass);checkId(entityId);
  return state.records.filter(r=>r.subjectId===subjectId&&r.dataClass===dataClass&&r.id===entityId).map(r=>structuredClone(r));
}
export function applyBatch(state,commands){
  if(!Array.isArray(commands)||!commands.length||commands.length>100)throw Error('Ungültige Batch-Größe');
  const records=[];let next=state;
  for(const cmd of commands){const result=applyCommand(next,cmd);next=result.state;records.push(result.record);}
  return {state:next,records};
}

export function migrateState(state){
  validateState(state);if(state.schemaVersion===2)return structuredClone(state);
  return validateState({...structuredClone(state),schemaVersion:2,removedRevisions:0,maintenanceEvents:1,revision:state.revision+1});
}
export function summarizeState(state){
  validateState(state);
  const latest=new Map();for(const r of state.records)latest.set(r.id,r);
  const dates=state.records.map(r=>r.recordedAt).sort();
  const kinds={};let documentBytes=0;
  for(const r of latest.values()){kinds[r.kind]=(kinds[r.kind]??0)+1;if(r.kind==='SourceDocument')documentBytes+=r.payload.byteLength;}
  return {schemaVersion:state.schemaVersion,revision:state.revision,profiles:selectProfiles(state).map(r=>({id:r.id,label:r.payload.label})),kinds,records:latest.size,revisions:state.records.length,documentBytes,from:dates[0]??null,to:dates.at(-1)??null};
}
// Delete entire revision chains. References in the technical sourceRefs
// contract are cascaded; unknown future domain relationships are not inferred.
export function planDeletion(state,request){
  validateState(state);if(!request||!['profile','entity','reset'].includes(request.type))throw Error('Ungültiger Löschauftrag');
  const removed=new Set();
  const sourceOnly=request.type==='entity'&&state.records.some(r=>r.id===request.id&&r.kind==='SourceDocument'&&r.subjectId===request.subjectId);
  if(request.type==='reset'){for(const r of state.records)removed.add(r.id);}
  else{
    checkId(request.subjectId);
    if(request.type==='profile'){
      if(!state.records.some(r=>r.kind==='Profile'&&r.id===request.subjectId))throw Error('Profil fehlt');
      for(const r of state.records)if(r.subjectId===request.subjectId)removed.add(r.id);
    }else{
      checkId(request.id);checkClass(request.dataClass);
      if(!state.records.some(r=>r.id===request.id&&r.subjectId===request.subjectId&&r.dataClass===request.dataClass&&r.kind!=='Profile'))throw Error('Entität fehlt');
      removed.add(request.id);
      // Conservative invalidation: derived technical results in this profile
      // have no validated dependency graph yet.
      for(const r of state.records)if(r.subjectId===request.subjectId&&['AnalysisResult','SimulationScenario','Forecast'].includes(r.kind))removed.add(r.id);
    }
    let changed;do{changed=false;for(const r of state.records){
      if(!removed.has(r.id)&&r.sourceRefs?.some(ref=>removed.has(ref.id))){removed.add(r.id);changed=true;}
      if(!sourceOnly&&r.kind==='LabEvidence'&&removed.has(r.payload.observationId)&&!removed.has(r.id)){removed.add(r.id);changed=true;}
      if(removed.has(r.id)&&r.kind==='ContextEvent'&&r.payload.contextSchema===1&&r.payload.importId&&!removed.has(r.payload.importId)){removed.add(r.payload.importId);changed=true;}
      if(removed.has(r.id)&&r.kind==='ExtractedLabRow'&&r.payload.importSchema===1&&!removed.has(r.payload.batchId)){removed.add(r.payload.batchId);changed=true;}
    }}while(changed);
  }
  const gone=state.records.filter(r=>removed.has(r.id)),remaining=state.records.filter(r=>!removed.has(r.id));
  const chunks=gone.filter(r=>r.kind==='SourceDocument').flatMap(r=>r.payload.chunkIds);
  const counts={},latest=new Map(),allLatest=new Map();for(const r of gone)latest.set(r.id,r);for(const r of state.records)allLatest.set(r.id,r);
  const preserved=[],append=[],retainedSamples=new Map(),preservedSourceIds=new Set();
  if(sourceOnly){
    for(const old of latest.values()){
      if(old.kind!=='LabObservation'||old.payload.labSchema!==1)continue;
      const candidates=remaining.filter(r=>r.kind==='LabEvidence'&&r.payload.observationId===old.id&&r.subjectId===old.subjectId&&r.payload.sampleId===old.payload.sampleId&&compatibleMeasurement(old.payload,r.payload.observation));
      const ev=candidates.at(-1);if(!ev)continue;
      let sample=retainedSamples.get(old.payload.sampleId)??allLatest.get(old.payload.sampleId);
      if(!sample||sample.kind!=='LabSample')continue;
      if(removed.has(sample.id)&&!retainedSamples.has(sample.id)){
        const original=sample,payload=retainedSample(original,ev);
        sample={...envelope('LabSample',original.subjectId,'synthetic',payload),id:original.id,revision:original.revision+1,sourceRefs:[{id:ev.id,revision:ev.revision}]};
        retainedSamples.set(sample.id,sample);append.push(sample);
      }
      const recordedAt=new Date().toISOString(),payload=retainedObservation(old,ev,sample,recordedAt);
      append.push({...envelope('LabObservation',old.subjectId,'synthetic',payload),id:old.id,revision:old.revision+1,recordedAt,sourceRefs:[{id:ev.id,revision:ev.revision},{id:sample.id,revision:sample.revision}]});
      preserved.push(old.id);preservedSourceIds.add(ev.payload.documentId);
    }
    // Independent evidence for measurements that were not retainable must not remain orphaned.
    const referenced=new Set([...remaining,...append].flatMap(r=>(r.sourceRefs??[]).map(x=>x.id)));
    const orphanIds=new Set(remaining.filter(r=>r.kind==='LabEvidence'&&removed.has(r.payload.observationId)&&!preserved.includes(r.payload.observationId)&&!referenced.has(r.id)).map(r=>r.id));
    if(orphanIds.size){for(const r of remaining.filter(r=>orphanIds.has(r.id))){gone.push(r);latest.set(r.id,r);removed.add(r.id);}for(let i=remaining.length-1;i>=0;i--)if(orphanIds.has(remaining[i].id))remaining.splice(i,1);}
  }
  for(const r of latest.values())counts[r.kind]=(counts[r.kind]??0)+1;
  const base=migrateState(state);
  const next=validateState({...base,revision:base.revision+1+append.length,removedRevisions:base.removedRevisions+gone.length,maintenanceEvents:base.maintenanceEvents+1,records:[...remaining,...append]});
  return {next,chunks,preservedSourceIds:[...preservedSourceIds],summary:{revision:state.revision,kinds:counts,entities:removed.size,revisions:gone.length,chunks:chunks.length,externalBackupsRemain:true,preservedObservations:preserved.length,preservedSamples:retainedSamples.size}};
}
export function fromLegacy(records){
  if(!Array.isArray(records)||records.length>9999)throw Error('Legacy-Migration zu groß');
  const profile=applyCommand(emptyState(),{type:'createProfile',label:'Migrierter Testtresor'});
  const converted=records.map((r,i)=>{
    checkId(r.id);if(r.revision!==i+1||r.previousRevision!==(i?i:null)||r.id!==records[0].id)throw Error('Legacy-Revisionskette ungültig');
    return {...envelope('Probe',profile.record.id,'synthetic',{value:text(r.payload,200)}),id:r.id,revision:r.revision,previousRevision:r.previousRevision,recordedAt:r.recordedAt};
  });
  return migrateState(validateState({...profile.state,records:[profile.record,...converted],revision:1+converted.length}));
}
