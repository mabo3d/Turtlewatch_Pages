import {validDay} from '../treatment/contracts.js';
import {lookupDefinition} from '../lab/catalog.js';
import {COMPARATORS,referenceStatus,validReference,distanceToReference} from './reference.js';
import {trends,exactDay} from './trends.js';
import {timeline} from './timeline.js';
import {RULESET_VERSION,CLINICAL_RULES} from './rules.js';
export const SCHEMA_VERSION='1.0',CORE_VERSION='1.0.0-technical';
export {RULESET_VERSION};
const str=x=>typeof x==='string'&&!!x.trim()&&x.length<=1000;
const rev=x=>Number.isSafeInteger(x)&&x>0;
const date=x=>validDay(x);
const scope=(x,s)=>x&&x.subjectId===s&&x.environment==='synthetic'&&(x.dataClass===undefined||x.dataClass==='synthetic');
const source=r=>({id:r.observationId,revision:r.revision});
const comparisonSignature=o=>JSON.stringify([o.collectedAt,o.datePrecision,o.analyteId,o.identityVerified,o.value,o.comparator,o.unit,o.unitStatus,o.rawUnit,o.method,o.sampleType,o.labName,o.reference?.lower,o.reference?.upper,o.reference?.lowerInclusive,o.reference?.upperInclusive,o.reference?.applicable,o.referenceVerified,o.labFlag,o.valueStatus]);
const same=xs=>[...new Map(xs.map(x=>[JSON.stringify(x),x])).values()];
function validTime(x,p){
 if(p==='unknown')return x===null;
 if(p==='exact-day'||p==='estimated')return date(x);
 return p==='exact-time'&&typeof x==='string'&&date(x.slice(0,10))&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)?$/.test(x);
}
function validObservation(o){
 return str(o.observationId)&&rev(o.revision)&&str(o.analyteId)&&str(o.rawLabel)&&typeof o.rawValue==='string'&&typeof o.rawUnit==='string'&&typeof o.identityVerified==='boolean'&&validTime(o.collectedAt,o.datePrecision)&&
 (o.value===null||Number.isFinite(o.value))&&(o.value===null?o.comparator===null:COMPARATORS.includes(o.comparator))&&['verified','unknown','inferred'].includes(o.unitStatus)&&(o.unit===null||str(o.unit))&&(o.unitStatus!=='verified'||str(o.unit))&&
 [o.method,o.sampleType,o.labName,o.sampleId].every(v=>v===null||str(v))&&['LOW','HIGH','NONE','UNKNOWN'].includes(o.labFlag)&&(o.qualityIssues===undefined||Array.isArray(o.qualityIssues)&&o.qualityIssues.every(i=>i&&typeof i.code==='string'))&&Array.isArray(o.sourceRefs)&&o.sourceRefs.every(r=>r&&typeof r==='object'&&!Array.isArray(r));
}
const pair=(a,b)=>a===null&&b===null||date(a)&&date(b)&&a<=b;
function validTreatment(t){
 if(!str(t.id)||!rev(t.revision)||!str(t.productId))return false;
 if(t.kind==='intake')return ['confirmed','withdrawn'].includes(t.status)&&['taken','skipped','unknown'].includes(t.state)&&date(t.at?.date)&&typeof t.at.time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t.at.time)&&Number.isInteger(t.at.offsetMinutes)&&Math.abs(t.at.offsetMinutes)<=840&&(t.amount===null||Number.isFinite(t.amount)&&t.amount>=0)&&typeof t.unit==='string';
 return t.kind==='plan'&&['planned','withdrawn'].includes(t.status)&&pair(t.startEarliest,t.startLatest)&&pair(t.endEarliest,t.endLatest)&&(!t.startLatest||!t.endEarliest||t.startLatest<t.endEarliest)&&['ongoing','bounded','unknown'].includes(t.endStatus)&&(t.endStatus==='bounded'?t.endEarliest!==null:t.endEarliest===null)&&
 (t.dosePerIntake===null||Number.isFinite(t.dosePerIntake)&&t.dosePerIntake>=0)&&(t.intakesPerWeek===null||Number.isSafeInteger(t.intakesPerWeek)&&t.intakesPerWeek>=0)&&typeof t.unit==='string'&&(t.cycle===null||Number.isInteger(t.cycle?.days)&&t.cycle.days>0&&Array.isArray(t.cycle.slots)&&t.cycle.slots.every(s=>s&&Number.isInteger(s.day)&&s.day>=1&&s.day<=t.cycle.days&&(s.amount===null||Number.isFinite(s.amount)&&s.amount>=0)&&typeof s.unit==='string'));
}
function validContext(c){
 return str(c.id)&&rev(c.revision)&&['confirmed','withdrawn'].includes(c.status)&&str(c.category)&&str(c.label)&&['exact-day','exact-time','day-range','estimated-day','unknown'].includes(c.precision)&&['reported','estimated','unknown'].includes(c.certainty)&&typeof c.from==='string'&&typeof c.to==='string'&&(c.precision==='unknown'?!c.from&&!c.to:date(c.from.slice(0,10))&&(!c.to||date(c.to.slice(0,10))&&c.from<=c.to))&&typeof c.unit==='string'&&(typeof c.value==='string'||c.value===null||Number.isFinite(c.value));
}
function empty(input){return {schemaVersion:SCHEMA_VERSION,coreVersion:CORE_VERSION,ruleSetVersion:RULESET_VERSION,asOfDate:date(input?.asOfDate)?input.asOfDate:null,environment:'synthetic',clinicalScope:'informational_not_diagnostic',clinicalRulesEnabled:false,errors:[],facts:[],trends:[],derived:[],treatmentAssociations:[],treatmentTimeline:[],doseChanges:[],findings:[],dataQuality:[],questions:[],blockedRules:CLINICAL_RULES.map(x=>({...x,sourceIds:[...x.sourceIds]}))};}
function addQuality(result,code,scope){result.dataQuality.push({code,scope});}
function fact(o,group,conflict){
 const status=conflict?'CONFLICT':referenceStatus({...o,reference:o.referenceVerified===false?null:o.reference});
 return {...structuredClone(o),factId:o.observationId+'@'+o.revision,conflict,status,referenceDistance:distanceToReference(o,status),observationSources:same(group.map(source)),sourceRefs:same(group.flatMap(x=>x.sourceRefs)),rawVariants:group.map(x=>({source:source(x),rawLabel:x.rawLabel,rawValue:x.rawValue,rawUnit:x.rawUnit,reference:structuredClone(x.reference)}))};
}
function consolidated(rows){
 const groups=new Map();
 for(const o of rows){const key=o.sampleId&&o.identityVerified?JSON.stringify([o.sampleId,o.analyteId]):JSON.stringify(['id',o.observationId]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(o);}
 const facts=[];
 for(const set of groups.values()){
  const bySig=new Map();for(const o of set){const k=o.identityVerified&&o.sampleId&&exactDay(o)&&o.unitStatus==='verified'&&str(o.unit)&&o.value!==null?comparisonSignature(o):JSON.stringify([o.observationId,o.revision,comparisonSignature(o),o.rawValue]);if(!bySig.has(k))bySig.set(k,[]);bySig.get(k).push(o);}
  const conflict=bySig.size>1||set.some(o=>o.reviewStatus==='conflict'||o.qualityIssues?.some(i=>i.code==='OBSERVATION_CONFLICT'&&i.status!=='resolved'));
  for(const g of bySig.values())facts.push(fact(g[0],g,conflict));
 }
 return facts;
}
function derived(facts){
 const out=[];
 for(const a of facts.filter(x=>x.analyteId==='CHOL'&&x.identityVerified&&!x.conflict&&x.sampleId&&exactDay(x)&&x.comparator==='EQ'&&x.unitStatus==='verified'&&['mg/dl','mg/dL','mmol/L','mmol/l'].includes(x.unit)&&Number.isFinite(x.value)&&x.value>=0)){
  const b=facts.find(x=>x.analyteId==='HDL'&&x.identityVerified&&!x.conflict&&x.sampleId===a.sampleId&&x.collectedAt===a.collectedAt&&x.datePrecision===a.datePrecision&&x.unit===a.unit&&x.unitStatus==='verified'&&x.comparator==='EQ'&&Number.isFinite(x.value)&&x.value>=0&&x.value<=a.value);
  if(b)out.push({kind:'calculated',parameter:'NON_HDL',formula:'CHOL_MINUS_HDL_V1',value:a.value-b.value,unit:a.unit,factIds:[a.factId,b.factId],sampleId:a.sampleId,status:'NO_REFERENCE_ASSESSMENT'});
 }
 return out;
}
// Pure, synchronous, deterministic. Current-data retrospective cut-off, not historical knowledge reconstruction.
export function analyze(input){
 const r=empty(input),sid=input?.subjectContext?.subjectId;
 if(input?.schemaVersion!==SCHEMA_VERSION||input?.ruleSetVersion!==RULESET_VERSION||input?.subjectContext?.environment!=='synthetic'||!str(sid)||!date(input?.asOfDate)||!['observations','treatments','contextEvents'].every(k=>Array.isArray(input?.[k])&&input[k].length<=10000)){
  r.errors.push({code:'INVALID_ENVELOPE_OR_UNSUPPORTED_SCOPE'});return r;
 }
 const lists=[input.observations,input.treatments,input.contextEvents];
 // A deterministic resource limit protects the low-memory offline target; never silently truncate.
 if(lists.reduce((n,x)=>n+x.length,0)>2000||input.observations.length*(input.treatments.length+input.contextEvents.length)>200000){r.errors.push({code:'ANALYSIS_RESOURCE_LIMIT'});return r;}
 if(lists.some(xs=>xs.some(x=>!x||x.subjectId!==sid))){r.errors.push({code:'SUBJECT_SCOPE_MISMATCH'});return r;}
 const observations=[],treatments=[],context=[];
 for(const o of input.observations){
  if(!scope(o,sid)||!['measured','reported'].includes(o.origin)){addQuality(r,'ORIGIN_EXCLUDED','observations');continue;}
  if(!['verified','conflict'].includes(o.reviewStatus)){addQuality(r,'UNCONFIRMED_EXCLUDED','observations');continue;}
  if(!validObservation(o)){addQuality(r,'INVALID_OBSERVATION','observations');continue;}
  if(o.collectedAt&&o.collectedAt.slice(0,10)>input.asOfDate){addQuality(r,'AFTER_CUTOFF',o.observationId);continue;}
  const identityVerified=o.identityVerified&&!!lookupDefinition(o.analyteId);
  observations.push({...Object.fromEntries(['observationId','revision','sampleId','labName','collectedAt','datePrecision','analyteId','rawLabel','rawValue','rawUnit','value','valueStatus','comparator','unit','unitStatus','reference','referenceVerified','labFlag','method','sampleType','sourceRefs','reviewStatus','origin','qualityIssues'].filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]])),identityVerified});
 }
 // A caller handing over inconsistent revisions is not allowed to select one silently.
 const duplicates=new Map();for(const o of observations){const a=duplicates.get(o.observationId)??[];a.push(o);duplicates.set(o.observationId,a);}
 const inconsistent=new Set([...duplicates].filter(([,xs])=>xs.some(o=>o.revision!==xs[0].revision||o.sampleId!==xs[0].sampleId||comparisonSignature(o)!==comparisonSignature(xs[0]))).map(([id])=>id));
 for(const id of inconsistent)addQuality(r,'INCONSISTENT_OBSERVATION_ID',id);
 const selected=observations.filter(o=>!inconsistent.has(o.observationId)).sort((a,b)=>(a.collectedAt??'~').localeCompare(b.collectedAt??'~')||a.observationId.localeCompare(b.observationId));
 r.facts=consolidated(selected);
 for(const f of r.facts){
  const flags=[];
  if(!f.identityVerified)flags.push('ANALYTE_UNKNOWN_OR_UNVALIDATED');
  if(f.unitStatus!=='verified')flags.push('UNIT_UNCONFIRMED');
  if(!exactDay(f))flags.push('DATE_UNCERTAIN');
  if(f.referenceVerified===false||!validReference(f.reference))flags.push('REFERENCE_UNKNOWN');
  if(f.value===null)flags.push('VALUE_MISSING_OR_NONNUMERIC');
  if(f.comparator&&f.comparator!=='EQ')flags.push('NOT_POINT_VALUE');
  if(!f.sampleId)flags.push('SAMPLE_UNKNOWN');
  if(f.conflict)flags.push('OBSERVATION_CONFLICT');
  if(['LOW','HIGH'].includes(f.labFlag)&&['BELOW_REFERENCE','ABOVE_REFERENCE','WITHIN_REFERENCE'].includes(f.status)&&f.status!==(f.labFlag==='LOW'?'BELOW_REFERENCE':'ABOVE_REFERENCE'))flags.push('SOURCE_FLAG_MISMATCH');
  for(const i of f.qualityIssues??[])if(i&&typeof i.code==='string'&&i.status!=='resolved')flags.push(i.code);
  for(const code of new Set(flags))addQuality(r,code,f.factId);
 }
 r.trends=trends(r.facts);r.derived=derived(r.facts);
 for(const t of r.trends)for(const issue of t.reasons??[])addQuality(r,issue,t.to);
 for(const t of input.treatments){if(scope(t,sid)&&t.origin==='reported'&&validTreatment(t))treatments.push(t);else addQuality(r,'TREATMENT_EXCLUDED','treatments');}
 for(const c of input.contextEvents){if(scope(c,sid)&&c.origin==='reported'&&validContext(c))context.push(c);else addQuality(r,'CONTEXT_EXCLUDED','context');}
 // Duplicate typed IDs at this contract boundary are ambiguous; never select a revision.
 const unique=xs=>{const counts=new Map();for(const x of xs)counts.set(x.id,(counts.get(x.id)??0)+1);return xs.filter(x=>{if(counts.get(x.id)===1)return true;addQuality(r,'DUPLICATE_CONTEXT_OR_TREATMENT',x.id);return false;});};
 const t=timeline(unique(treatments),unique(context),r.facts,input.asOfDate);
 r.treatmentTimeline=t.planRows;r.doseChanges=t.doseChanges;r.treatmentAssociations=t.associations;r.dataQuality.push(...t.quality);
 for(const q of r.dataQuality.filter(x=>['UNIT_UNCONFIRMED','DATE_UNCERTAIN','INTERVAL_BOUNDARY_UNKNOWN','SOURCE_FLAG_MISMATCH','OBSERVATION_CONFLICT','ANALYTE_UNKNOWN_OR_UNVALIDATED'].includes(x.code)))r.questions.push({code:q.code,scope:q.scope,messageKey:'quality.'+q.code});
 // Only audit facts are emitted. No clinical patterns, target values, alarms, or recommendations.
 return r;
}
