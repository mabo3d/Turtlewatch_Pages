import {CATALOG_VERSION,lookupDefinition,catalogMatches,unknownId} from './catalog.js';
import {readNumber,normalizeDate} from './recognition.js';
export const LAB_SCHEMA=1;
const bounded=(v,max=500)=>{if(typeof v!=='string'||v.length>max)throw Error('Ungültiger Labor-Rohtext');return v;};
const optional=(v,max)=>bounded(v??'',max);
const flags=['LOW','HIGH','NONE','UNKNOWN'];
const precision=['exact-day','exact-time','estimated','unknown'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isId=v=>typeof v==='string'&&UUID.test(v);
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function parseManualNumber(raw,mode='auto',decimal='auto'){
 if(mode==='qualitative')return {value:null,comparator:null,valueStatus:'qualitative'};
 if(mode==='missing'||mode==='unreadable')return {value:null,comparator:null,valueStatus:mode};
 if(!raw.trim())return {value:null,comparator:null,valueStatus:'missing'};
 let n=readNumber(raw);
 if(n.value===null&&['comma','dot','group-comma','group-dot'].includes(decimal)){
   const m=raw.trim().match(/^(<=|>=|≤|≥|<|>|=)?\s*([+-]?\d+(?:[.,]\d+)?)$/);
   const sep=decimal.endsWith('comma')?',':'.',group=decimal.startsWith('group');
   if(m&&m[2].includes(sep)&&(!group||/^[+-]?\d{1,3}[.,]\d{3}$/.test(m[2]))){
     const x=m[2].replace(sep,group?'':'.');n={value:Number(x),comparator:({'<':'LT','<=':'LTE','≤':'LTE','>':'GT','>=':'GTE','≥':'GTE','=':'EQ'})[m[1]]??'EQ'};
   }
 }
 return {value:Number.isFinite(n.value)?n.value:null,comparator:n.comparator??null,valueStatus:Number.isFinite(n.value)?'numeric':'ambiguous'};
}
function labDate(raw,datePrecision){
 if(datePrecision==='unknown')return null;
 if(datePrecision==='exact-day'||datePrecision==='estimated')return normalizeDate(raw);
 if(datePrecision==='exact-time'){
   const m=raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/);
   if(m&&normalizeDate(m[1])&&+m[2]<24&&+m[3]<60&&(!m[4]||+m[4]<60)&&(!m[5]||m[5]==='Z'||(+m[5].slice(1,3)<=23&&+m[5].slice(4)<=59)))return raw;
 }
 return null;
}
function reference(input,decimal){
 const textOriginal=optional(input.rawReference),lo=optional(input.lower,80),hi=optional(input.upper,80);
 const lower=lo?parseManualNumber(lo,'auto',decimal):null,upper=hi?parseManualNumber(hi,'auto',decimal):null;
 const valid=(!lo||lower.valueStatus==='numeric'&&lower.comparator==='EQ')&&(!hi||upper.valueStatus==='numeric'&&upper.comparator==='EQ')&&(!lower||!upper||lower.value<=upper.value);
 const applies=input.referenceApplicable===true?true:input.referenceApplicable===false?false:null;
 const lowerInclusive=typeof input.lowerInclusive==='boolean'?input.lowerInclusive:null,upperInclusive=typeof input.upperInclusive==='boolean'?input.upperInclusive:null;
 const r={lower:valid?lower?.value??null:null,upper:valid?upper?.value??null:null,lowerInclusive:valid&&lower?lowerInclusive:null,upperInclusive:valid&&upper?upperInclusive:null,textOriginal:textOriginal||null,source:textOriginal||lo||hi?'user-transcription':null,applicable:applies};
 return {reference:r,referenceValid:!!valid&&!!(lo||hi)&&applies===true&&(!lo||lowerInclusive!==null)&&(!hi||upperInclusive!==null),rawLower:lo,rawUpper:hi};
}
function issue(code,fields,blockingScope='comparison'){return {code,scope:'field',fields,blockingScope,status:'open',origin:'technical'};}
export function referenceStatus(o){
 if(o.valueStatus!=='numeric'||o.comparator!=='EQ'||o.unitStatus!=='verified'||!o.referenceValid)return 'UNKNOWN';
 const r=o.reference,v=o.value;
 if(r.lower!==null&&(v<r.lower||v===r.lower&&!r.lowerInclusive))return 'LOW';
 if(r.upper!==null&&(v>r.upper||v===r.upper&&!r.upperInclusive))return 'HIGH';
 return 'WITHIN_REPORTED_BOUNDS';
}
export function buildManualDraft(subjectId,input,local=[]){
 assert(isId(subjectId),'Profil ausdrücklich wählen');
 const rawLabel=optional(input.rawLabel,120),rawValue=optional(input.rawValue),rawUnit=optional(input.rawUnit,80),rawDate=optional(input.rawDate,80),rawFlag=optional(input.rawFlag,80),rawReportDate=optional(input.rawReportDate,80);
 const datePrecision=input.datePrecision??'unknown';assert(precision.includes(datePrecision),'Ungültige Datumsgenauigkeit');
 const decimal=input.decimal??'auto',valueMode=input.valueMode??'auto';
 assert(['auto','comma','dot','group-comma','group-dot'].includes(decimal)&&['auto','qualitative','missing','unreadable'].includes(valueMode),'Ungültiger Zahlenmodus');
 const candidates=catalogMatches(rawLabel,local).map(d=>d.analyteId);
 const selected=input.analyteId??'',def=lookupDefinition(selected,local);
 assert(!selected||selected==='UNKNOWN'||!!def,'Unbekannte Katalog-ID');
 const analyteId=selected==='UNKNOWN'&&rawLabel.trim()?unknownId(rawLabel):def?.analyteId??null;
 const n=parseManualNumber(rawValue,valueMode,decimal),collectedAt=labDate(rawDate,datePrecision);
 const unitStatus=input.unitConfirmed===true&&rawUnit.trim()?'verified':'unknown',unit=unitStatus==='verified'?rawUnit.trim():null;
 const labFlag=input.labFlag??'UNKNOWN';assert(flags.includes(labFlag),'Ungültiges Laborflag');
 const ref=reference(input,decimal);
 const sourceDocumentId=input.sourceDocumentId||null,sampleId=input.sampleId||null,correctionId=input.correctionId||null;
 for(const x of [sourceDocumentId,sampleId,correctionId])assert(x===null||isId(x),'Ungültige Quellen-/Proben-ID');
 const importRowId=input.importRowId??null;assert(importRowId===null||isId(importRowId),'Ungültige Importzeile');
 const observation={schemaVersion:LAB_SCHEMA,subjectId,environment:'synthetic',origin:'reported',collectedAt,datePrecision:collectedAt?datePrecision:'unknown',analyteId,rawLabel,rawValue,rawUnit,rawDate,rawFlag,rawReportDate,reportDate:normalizeDate(rawReportDate),...n,unit,unitStatus,reference:ref.reference,referenceValid:ref.referenceValid,rawLower:ref.rawLower,rawUpper:ref.rawUpper,labFlag,reviewStatus:'pending',mappingVersion:def?.version??CATALOG_VERSION,catalogVersion:CATALOG_VERSION,method:optional(input.method,120)||null,sampleType:optional(input.sampleType,120)||null,sourceRefs:[],provenance:importRowId?{type:'structured-import',actor:'user',fieldSource:'reviewed-transcription',importRowId}:{type:'manual',actor:'user',fieldSource:'user-transcription'},referenceStatus:'UNKNOWN'};
 observation.referenceStatus=referenceStatus(observation);
 const issues=[];
 if(!rawLabel.trim()||!analyteId||input.parameterConfirmed!==true)issues.push(issue('ANALYTE_UNCONFIRMED',['rawLabel','analyteId'],'commit'));
 if(candidates.length>1)issues.push(issue('ALIAS_CONFLICT',['rawLabel']));
 if(analyteId?.startsWith('UNKNOWN:'))issues.push(issue('ANALYTE_UNKNOWN',['analyteId']));
 if(def?.status!=='approved')issues.push(issue('CATALOG_NOT_VALIDATED',['analyteId']));
 if(!collectedAt)issues.push(issue('DATE_AMBIGUOUS',['rawDate']));
 if(!normalizeDate(rawReportDate)&&rawReportDate)issues.push(issue('REPORT_DATE_UNKNOWN',['rawReportDate']));
 if(n.valueStatus==='ambiguous'||n.valueStatus==='missing'||n.valueStatus==='unreadable'||n.valueStatus==='qualitative'&&!rawValue.trim())issues.push(issue('VALUE_AMBIGUOUS',['rawValue'],'commit'));
 if(n.valueStatus==='qualitative'||n.comparator&&n.comparator!=='EQ')issues.push(issue('NOT_POINT_VALUE',['rawValue']));
 if(unitStatus!=='verified')issues.push(issue('UNIT_UNKNOWN',['rawUnit']));
 if(!ref.referenceValid)issues.push(issue('REFERENCE_UNKNOWN',['reference'],'reference'));
 if(['LOW','HIGH'].includes(labFlag)&&observation.referenceStatus!=='UNKNOWN'&&labFlag!==observation.referenceStatus)issues.push(issue('SOURCE_FLAG_MISMATCH',['labFlag','reference'],'reference'));
 const rawInput={rawLabel,rawValue,rawUnit,rawDate,rawFlag,rawReportDate,datePrecision,decimal,valueMode,analyteId:selected,parameterConfirmed:input.parameterConfirmed===true,unitConfirmed:input.unitConfirmed===true,rawReference:ref.reference.textOriginal??'',lower:ref.rawLower,upper:ref.rawUpper,lowerInclusive:typeof input.lowerInclusive==='boolean'?input.lowerInclusive:null,upperInclusive:typeof input.upperInclusive==='boolean'?input.upperInclusive:null,referenceApplicable:input.referenceApplicable===true?true:input.referenceApplicable===false?false:null,labFlag,method:observation.method??'',sampleType:observation.sampleType??'',sourceDocumentId,sampleId,correctionId,correctionReason:optional(input.correctionReason,500),labName:optional(input.labName,120),sampleCode:optional(input.sampleCode,120)};
 if(importRowId)rawInput.importRowId=importRowId;
 return {labSchema:LAB_SCHEMA,status:'pending',rawInput,observation,issues,candidates,localDefinitionId:def?.analyteId.startsWith('CUSTOM:')?def.analyteId:null};
}
export function eligibility(o,issues=[]){
 return {archive:o.reviewStatus==='verified',calendar:o.reviewStatus==='verified'&&!!o.collectedAt,pointComparison:false,realAnalysis:false,reasons:[...new Set(['SYNTHETIC_ONLY','CATALOG_NOT_VALIDATED',...issues.map(i=>i.code)])]};
}
export function makeSample(id,subjectId,draft){
 const o=draft.observation,i=draft.rawInput;
 return {labSchema:LAB_SCHEMA,sampleId:id,subjectId,collectedAt:o.collectedAt,datePrecision:o.datePrecision,rawDate:o.rawDate,reportDate:o.reportDate,rawReportDate:o.rawReportDate,labName:i.labName||null,sampleCode:i.sampleCode||null,sampleType:o.sampleType,origin:'reported'};
}
// Boundary checks for newly persisted typed records. Historic generic prototype
// entities have no labSchema and are excluded by the domain service.
export function validateLabEntity(record,prior){
 const p=record.payload,k=record.kind;
 if(!['LabSample','LabObservation','ManualLabDraft','AnalyteDefinition'].includes(k))return;
 assert(record.dataClass==='synthetic'&&record.environment==='synthetic','Falscher Labor-Datenbereich');
 if(!p.labSchema)return; // old dev.5/6 generic test entities remain readable
 assert(p.labSchema===1,'Unbekanntes Laborschema');
 const refs=record.sourceRefs.map(ref=>prior.find(r=>r.id===ref.id&&r.revision===ref.revision));
 if(k==='AnalyteDefinition'){const d=p.definition;assert(d?.analyteId==='CUSTOM:'+record.id&&d.status==='local-unvalidated'&&d.version===String(record.revision)&&Array.isArray(d.aliases)&&d.aliases.length>0&&d.unitMappings?.length===0,'Ungültige lokale Definition');return;}
 if(k==='ManualLabDraft'){
   assert(['pending','committed'].includes(p.status)&&p.observation?.reviewStatus==='pending'&&p.observation.subjectId===record.subjectId&&Array.isArray(p.issues)&&p.rawInput&&isId(p.observationId)&&isId(p.newSampleId),'Ungültiger Laborentwurf');
   const local=refs.filter(r=>r?.kind==='AnalyteDefinition'&&r.payload.labSchema===1).map(r=>r.payload.definition);
   const rebuilt=buildManualDraft(record.subjectId,p.rawInput,local);
   if(p.rawInput.importRowId){
     const row=refs.find(r=>r?.kind==='ExtractedLabRow'&&r.id===p.rawInput.importRowId&&r.payload.importSchema===1);
     assert(row&&row.payload.observationId===p.observationId&&row.payload.status==='open','Importentwurf ohne passende Rohzeile');
     const expected=buildManualDraft(record.subjectId,{...row.payload.reviewInput,importRowId:row.id,sourceDocumentId:row.payload.documentId,correctionId:null},local);
     assert(row.payload.reviewMappingVersion===expected.observation.mappingVersion&&(!row.payload.extracted.source.coordinateSpace||row.payload.reviewInput.originalReviewed===true&&typeof row.payload.reviewInput.reviewLocation==='string'&&row.payload.reviewInput.reviewLocation.trim()&&row.payload.reviewInput.reviewLocation.length<=300)&&same(expected.rawInput,p.rawInput)&&(!row.payload.extracted.warnings.some(w=>w.endsWith('FORMULA_MISSING')||w.endsWith('FORMULA_CACHE'))||row.payload.reviewInput.formulaReviewed===true),'Importentwurf weicht von gesicherter Prüfung ab');
   }
   assert(same(rebuilt.observation,p.observation)&&rebuilt.issues.filter(i=>i.blockingScope==='commit').every(i=>p.issues.some(x=>x.code===i.code&&x.blockingScope==='commit')),'Laborentwurf stimmt nicht mit Rohdaten überein');
   return;
 }
 if(k==='LabSample'){assert(p.sampleId===record.id&&p.subjectId===record.subjectId&&precision.includes(p.datePrecision)&&p.collectedAt===labDate(p.rawDate,p.datePrecision)&&p.origin==='reported','Ungültiger Probenvertrag');return;}
 assert(p.observationId===record.id&&p.subjectId===record.subjectId&&p.environment==='synthetic'&&p.origin==='reported'&&p.reviewStatus==='verified'&&p.schemaVersion===1&&isId(p.sampleId)&&p.rawLabel?.trim()&&p.analyteId&&p.unitStatus&&flags.includes(p.labFlag)&&Array.isArray(p.qualityIssues)&&p.eligibility?.realAnalysis===false&&p.eligibility?.pointComparison===false,'Ungültiger Beobachtungsvertrag');
 const sample=refs.find(r=>r?.kind==='LabSample'&&r.id===p.sampleId&&r.payload.labSchema===1),draft=refs.find(r=>r?.kind==='ManualLabDraft'&&r.payload.labSchema===1);
 assert(sample&&draft&&sample.payload.collectedAt===p.collectedAt&&sample.payload.datePrecision===p.datePrecision&&draft.payload.observationId===p.observationId,'Beobachtung ohne passende Probe/Entwurf');
 assert(draft.payload.status==='pending'&&!draft.payload.issues.some(i=>i.blockingScope==='commit')&&Object.entries(draft.payload.observation).filter(([k])=>!['reviewStatus','sourceRefs'].includes(k)).every(([k,v])=>same(v,p[k]))&&!p.qualityIssues.some(i=>i.blockingScope==='commit'),'Ungeprüfte oder abweichende Beobachtung');
 assert(Array.isArray(p.sourceRefs)&&p.sourceRefs.length===record.sourceRefs.length&&p.sourceRefs.every(r=>record.sourceRefs.some(x=>x.id===r.entityId&&x.revision===r.revision)),'Ungültiger Herkunftsbezug');
}
