import {cycleDay} from './cycle.js';
import {TREATMENT_KINDS,ref,productKey,intervalPrecision,intervalMatch,intakeInstant,validDay} from './contracts.js';
const confirm=c=>{if(c!=='BESTÄTIGEN')throw Error('Eingaben ausdrücklich bestätigen');};
const command=(sid,kind,payload,sourceRefs=[],old=null)=>({type:old?'reviseEntity':'createEntity',subjectId:sid,dataClass:'synthetic',kind,payload:{treatmentSchema:1,...payload},sourceRefs,...(old?{id:old.id,expectedEntityRevision:old.revision}:{})});
export async function readTreatment(s,sid){
 const all=(await Promise.all(TREATMENT_KINDS.map(k=>s.entities(sid,'synthetic',k)))).flat().filter(x=>x.payload.treatmentSchema===1);
 return {products:all.filter(x=>x.kind==='TreatmentProduct'),intervals:all.filter(x=>x.kind==='TreatmentInterval'),intakes:all.filter(x=>x.kind==='TreatmentIntake'),drafts:all.filter(x=>x.kind==='TreatmentDraft'),tablets:all.filter(x=>x.kind==='TreatmentTabletConfig')};
}
function requireRecord(list,id,old=null){const r=list.find(x=>x.id===id);if(!r||old&&r.revision!==old.revision)throw Error('Präparat-/Revisionskonflikt');return r;}
async function current(s,sid,rev){if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');const m=await readTreatment(s,sid);if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');return m;}
export async function saveProduct(s,sid,input,rev,old,c){
 confirm(c);const m=await current(s,sid,rev),p={category:input.category,name:input.name.trim(),substance:input.substance.trim(),form:input.form.trim(),notes:input.notes.trim()};
 if(old)requireRecord(m.products,old.id,old);
 const duplicate=m.products.find(x=>productKey(x.payload)===productKey(p)&&x.id!==old?.id);
 if(duplicate)throw Error('Präparat bereits vorhanden – vorhandenen Eintrag wählen');
 return s.commit(command(sid,'TreatmentProduct',p,[],old),rev);
}
function plan(input){const p={productId:input.productId,origin:'reported',status:'planned',startEarliest:input.startEarliest,startLatest:input.startLatest,endEarliest:input.endEarliest,endLatest:input.endLatest,dosePerIntake:input.dosePerIntake,unit:input.unit.trim(),intakesPerWeek:input.intakesPerWeek,schedule:input.schedule.trim(),notes:input.notes.trim(),cycle:input.cycle??null,predecessorId:null};return {...p,datePrecision:intervalPrecision(p)};}
export async function saveInterval(s,sid,input,rev,old,c){
 confirm(c);const m=await current(s,sid,rev),p=plan(input),product=requireRecord(m.products,p.productId);
 if(old){requireRecord(m.intervals,old.id,old);p.predecessorId=old.payload.predecessorId;}
 if(m.intervals.some(x=>x.id!==old?.id&&JSON.stringify(x.payload)===JSON.stringify({treatmentSchema:1,...p})))throw Error('Identisches Planintervall existiert bereits');
 return s.commit(command(sid,'TreatmentInterval',p,[ref(product),...(p.predecessorId?[old.sourceRefs.find(x=>x.id===p.predecessorId)]:[])],old),rev);
}
// Close and replace atomically at an explicitly supplied exact calendar boundary.
export async function changeInterval(s,sid,old,input,rev,c){
 confirm(c);const m=await current(s,sid,rev),o=requireRecord(m.intervals,old.id,old),p=plan(input),product=requireRecord(m.products,p.productId);
 if(o.payload.status!=='planned'||o.payload.productId!==p.productId||!validDay(p.startEarliest)||p.startEarliest!==p.startLatest||o.payload.startLatest===null||p.startEarliest<=o.payload.startLatest||o.payload.endEarliest!==null&&p.startEarliest>=o.payload.endEarliest)throw Error('Änderungsdatum muss eindeutig im bisherigen Intervall liegen');
 p.predecessorId=o.id;
 const closed={...o.payload,endEarliest:p.startEarliest,endLatest:p.startEarliest};closed.datePrecision=intervalPrecision(closed);
 return s.commitBatch([command(sid,'TreatmentInterval',closed,o.sourceRefs,o),command(sid,'TreatmentInterval',p,[ref(product),{id:o.id,revision:o.revision+1}])],rev);
}
export async function saveIntake(s,sid,input,rev,old,c){
 confirm(c);const m=await current(s,sid,rev),product=requireRecord(m.products,input.productId),interval=input.intervalId?requireRecord(m.intervals,input.intervalId):null;
 if(old)requireRecord(m.intakes,old.id,old);
 const p={productId:product.id,intervalId:interval?.id??null,origin:'reported',status:'confirmed',state:input.state,at:input.at,amount:input.amount,unit:input.unit.trim(),notes:input.notes.trim()};
 return s.commit(command(sid,'TreatmentIntake',p,[ref(product),...(interval?[ref(interval)]:[])],old),rev);
}
export async function withdrawTreatment(s,sid,old,rev,c){
 confirm(c);const m=await current(s,sid,rev),o=requireRecord(old.kind==='TreatmentInterval'?m.intervals:m.intakes,old.id,old);
 return s.commit(command(sid,o.kind,{...o.payload,status:'withdrawn'},o.sourceRefs,o),rev);
}
// Neutral temporal association for later analysis, not a medical assessment.
// No assumed intake from plans. Ambiguous dates and overlapping plans remain visible.
export function treatmentAt(m,day){
 return {plans:m.intervals.filter(x=>x.payload.status==='planned').map(record=>({record,match:intervalMatch(record.payload,day),cycle:cycleDay(record.payload.cycle,day)})).filter(x=>x.match!=='outside'),intakes:m.intakes.filter(x=>x.payload.status==='confirmed'&&x.payload.at.date===day).sort((a,b)=>intakeInstant(a.payload).localeCompare(intakeInstant(b.payload)))};
}
export function treatmentQuality(m,day){
 const {plans,intakes}=treatmentAt(m,day),issues=[];
 for(const a of plans){
  if(a.match!=='certain')issues.push({code:'UNCERTAIN_INTERVAL',id:a.record.id});
  if(a.record.payload.cycle===null)issues.push({code:'UNSTRUCTURED_SCHEDULE',id:a.record.id});
  if(a.cycle?a.cycle.slots.some(s=>s.amount===null):a.record.payload.dosePerIntake===null)issues.push({code:'UNKNOWN_AMOUNT',id:a.record.id});
  const p=a.record.payload,pre=m.intervals.find(x=>x.id===p.predecessorId);
  if(p.predecessorId&&(!pre||pre.payload.status!=='planned'||pre.payload.endEarliest!==p.startEarliest||pre.payload.endLatest!==p.startLatest))issues.push({code:'STALE_CHANGE_CHAIN',id:a.record.id});
  if(p.cycle?.days===7&&p.intakesPerWeek!==null&&p.cycle.slots.length!==p.intakesPerWeek)issues.push({code:'FREQUENCY_CONFLICT',id:a.record.id});
  if(plans.some(b=>b.record.id!==a.record.id&&b.record.payload.productId===a.record.payload.productId))issues.push({code:'OVERLAPPING_INTERVAL',id:a.record.id});
 }
 for(const r of intakes){
  const p=r.payload,plan=m.intervals.find(x=>x.id===p.intervalId);
  if(p.intervalId&&(!plan||plan.payload.status!=='planned'||intervalMatch(plan.payload,p.at.date)==='outside'||!r.sourceRefs.some(x=>x.id===plan.id&&x.revision===plan.revision)))issues.push({code:'STALE_PLAN_REFERENCE',id:r.id});
  if(p.state==='unknown'||p.state==='taken'&&p.amount===null)issues.push({code:'UNKNOWN_REPORT',id:r.id});
 }
 return {plans,intakes,issues};
}
export function treatmentForSample(m,sample,subjectId){
 if(sample?.kind!=='LabSample'||sample.subjectId!==subjectId||sample.dataClass!=='synthetic'||sample.payload.labSchema!==1||!['exact-day','exact-time'].includes(sample.payload.datePrecision))return {quality:'unknown',plans:[],intakes:[],issues:[]};
 if([...m.intervals,...m.intakes].some(r=>r.subjectId!==subjectId||r.dataClass!=='synthetic'))throw Error('Fremder Therapiebestand');
 const day=sample.payload.collectedAt?.slice(0,10);if(!validDay(day))return {quality:'unknown',plans:[],intakes:[],issues:[]};
 const data=treatmentQuality(m,day),raw=sample.payload.collectedAt;
 // Time comparisons only with an explicitly stated UTC offset. No inferred timezone.
 const instant=sample.payload.datePrecision==='exact-time'&&/(Z|[+-]\d{2}:\d{2})$/.test(raw)?Date.parse(raw):NaN;
 const relations=data.intakes.map(record=>({record,relation:Number.isFinite(instant)?(Date.parse(intakeInstant(record.payload))<instant?'before':Date.parse(intakeInstant(record.payload))===instant?'same':'after'):'unknown'}));
 if(Number.isFinite(instant)){
  const prior=new Map();
  for(const record of m.intakes.filter(r=>r.payload.status==='confirmed'&&r.payload.state==='taken'&&Date.parse(intakeInstant(r.payload))<instant).sort((a,b)=>intakeInstant(b.payload).localeCompare(intakeInstant(a.payload))))if(!prior.has(record.payload.productId))prior.set(record.payload.productId,record);
  for(const record of prior.values())if(!relations.some(x=>x.record.id===record.id))relations.push({record,relation:'last-prior'});
 }
 return {quality:Number.isFinite(instant)?'exact-time-same-calendar-day':sample.payload.datePrecision==='exact-time'?'calendar-day-only-local-time':'calendar-day-only',...data,relations};
}
export async function saveDraft(s,sid,editor,mode,target,fields,rev){
 const m=await current(s,sid,rev),old=m.drafts.find(x=>x.payload.editor===editor);
 return s.commit(command(sid,'TreatmentDraft',{editor,mode,target,fields,status:'pending'},target?[target]:[],old),rev);
}
const clearDraftCommand=(sid,d)=>command(sid,'TreatmentDraft',{editor:d.payload.editor,mode:'new',target:null,fields:{},status:'cleared'},[],d);
export async function discardDraft(s,sid,d,rev){return s.commit(clearDraftCommand(sid,d),rev);}
// Atomically consume the saved draft alongside the confirmed domain write.
export function consumeDraft(s,sid,d){
 if(!d||d.payload.status!=='pending')return s;
 return {revision:()=>s.revision(),entities:(...a)=>s.entities(...a),commit:async(cmd,r)=>(await s.commitBatch([cmd,clearDraftCommand(sid,d)],r))[0],commitBatch:async(cmds,r)=>(await s.commitBatch([...cmds,clearDraftCommand(sid,d)],r)).slice(0,cmds.length)};
}

// Versioned product-specific evidence; no inferred divisibility. Explicit confirmation only.
export async function saveTabletConfig(s,sid,input,rev,old,c){
 confirm(c);const m=await current(s,sid,rev),product=requireRecord(m.products,input.productId);
 const p={productId:product.id,effectiveFrom:input.effectiveFrom,strength:input.strength,unit:input.unit,divisors:input.divisors,source:input.source.trim(),sourceVersion:input.sourceVersion.trim(),verifiedOn:input.verifiedOn,status:'confirmed'};
 if(!product.payload.substance.trim()||!product.payload.form.trim())throw Error('Wirkstoff und konkrete Darreichungsform im Präparat belegen');
 if(old){requireRecord(m.tablets,old.id,old);if(old.payload.productId!==product.id)throw Error('Präparat unveränderlich');}
 return s.commit(command(sid,'TreatmentTabletConfig',p,old?old.sourceRefs:[ref(product)],old),rev);
}
export async function withdrawTabletConfig(s,sid,old,rev,c){
 confirm(c);const m=await current(s,sid,rev),o=requireRecord(m.tablets,old.id,old);
 return s.commit(command(sid,'TreatmentTabletConfig',{...o.payload,status:'withdrawn'},o.sourceRefs,o),rev);
}
