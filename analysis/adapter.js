import {analyze,SCHEMA_VERSION,RULESET_VERSION} from './core.js';
import {queryObservations} from '../lab/manual.js';
import {readTreatment} from '../treatment/store.js';
import {readContext} from '../context/store.js';
import {compatibleMeasurement} from '../lab/evidence.js';
const snapshots=new WeakMap(); // Session-bound, never persisted or reused across unlocking/restore.
const source=r=>({id:r.id,revision:r.revision});
const number=x=>x===null||!Number.isFinite(Number(x))?null:Number(x); // Exact tablet fractions remain in source records; technical legacy analysis has no fraction contract.
export async function collectAnalysisInput(session,subjectId,asOfDate){
 const before=await session.revision();
 if(!(await session.profiles()).some(p=>p.id===subjectId))throw Error('Fiktives Profil nicht vorhanden');
 const [obs,samples,treatment,context,evidence]=await Promise.all([queryObservations(session,subjectId),session.entities(subjectId,'synthetic','LabSample'),readTreatment(session,subjectId),readContext(session,subjectId),session.entities(subjectId,'synthetic','LabEvidence')]);
 if(await session.revision()!==before)throw Error('Bestand geändert – Analyse erneut starten');
 const metadata={subjectId,environment:'synthetic'};
 const observations=obs.map(o=>{
  const sample=samples.find(s=>s.id===o.sampleId&&s.payload.labSchema===1&&s.subjectId===subjectId&&s.payload.collectedAt===o.collectedAt);
  const links=evidence.filter(e=>e.payload.evidenceSchema===1&&e.payload.observationId===o.id&&e.payload.sampleId===o.sampleId),current=links.filter(e=>compatibleMeasurement(o,e.payload.observation)),historical=links.filter(e=>!current.includes(e));
  const refs=[...o.sourceRefs,...current.map(e=>({entityId:e.id,revision:e.revision,documentId:e.payload.documentId,location:e.payload.location,source:'independent-evidence'}))];
  const quality=[...o.qualityIssues,...historical.map(e=>({code:'EVIDENCE_HISTORICAL_REVISION',status:'open',entityId:e.id,revision:e.revision}))];
  return {...metadata,observationId:o.observationId,revision:o.revision,sampleId:sample?.id??null,labName:sample?.payload.labName??null,collectedAt:o.collectedAt,datePrecision:o.datePrecision,analyteId:o.analyteId,identityVerified:!o.analyteId.startsWith('UNKNOWN:')&&!o.analyteId.startsWith('CUSTOM:')&&!o.qualityIssues.some(x=>['ALIAS_CONFLICT','ANALYTE_UNCONFIRMED'].includes(x.code)&&x.status!=='resolved'),rawLabel:o.rawLabel,rawValue:o.rawValue,rawUnit:o.rawUnit,value:o.value,valueStatus:o.valueStatus,comparator:o.comparator,unit:o.unit,unitStatus:o.unitStatus,reference:o.reference,referenceVerified:o.referenceValid,labFlag:o.labFlag,method:o.method,sampleType:o.sampleType,sourceRefs:refs,reviewStatus:o.reviewStatus,origin:o.origin,qualityIssues:quality};
 });
 const product=id=>treatment.products.find(p=>p.id===id);
 const treatments=treatment.intervals.map(r=>{const p=r.payload,pr=product(p.productId);return {...metadata,id:r.id,revision:r.revision,kind:'plan',origin:p.origin,status:p.status,productId:p.productId,productSource:pr?source(pr):null,product:pr?.payload.name??null,startEarliest:p.startEarliest,startLatest:p.startLatest,endEarliest:p.endEarliest,endLatest:p.endLatest,endStatus:p.endEarliest===null?'ongoing':'bounded',dosePerIntake:number(p.dosePerIntake),unit:p.unit,intakesPerWeek:p.intakesPerWeek,cycle:p.cycle?{...p.cycle,slots:p.cycle.slots.map(s=>({...s,amount:number(s.amount)}))}:null,predecessorId:p.predecessorId};});
 for(const r of treatment.intakes){const p=r.payload;treatments.push({...metadata,id:r.id,revision:r.revision,kind:'intake',origin:p.origin,status:p.status,productId:p.productId,at:p.at,state:p.state,amount:number(p.amount),unit:p.unit});}
 const contextEvents=context.events.map(r=>({...metadata,id:r.id,revision:r.revision,status:r.payload.status,origin:'reported',...r.payload.input}));
 return {repositoryRevision:before,input:{schemaVersion:SCHEMA_VERSION,subjectContext:metadata,observations,treatments,contextEvents,asOfDate,ruleSetVersion:RULESET_VERSION}};
}
export async function analyzeRepository(session,subjectId,asOfDate){
 const {repositoryRevision,input}=await collectAnalysisInput(session,subjectId,asOfDate),result=analyze(input);
 if(await session.revision()!==repositoryRevision)throw Error('Bestand geändert – Analyse erneut starten');
 const snapshot={repositoryRevision,subjectId,result};snapshots.set(snapshot,{session,subjectId,repositoryRevision});return snapshot;
}
export async function analysisIsCurrent(session,snapshot,subjectId){try{const bound=snapshot&&snapshots.get(snapshot);return !!bound&&bound.session===session&&bound.subjectId===subjectId&&snapshot.subjectId===subjectId&&snapshot.repositoryRevision===bound.repositoryRevision&&(await session.profiles()).some(p=>p.id===subjectId)&&await session.revision()===bound.repositoryRevision;}catch{return false;}}
