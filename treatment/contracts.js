import {validDivisors,amountUnits} from './amounts.js';
import {validCycle} from './cycle.js';
// AP-05.01: documentation only; no pharmacological inference, conversion or recommendations.
import {validateDailyInput,observedAt} from '../daily/contracts.js';
export const TREATMENT_KINDS=Object.freeze(['TreatmentProduct','TreatmentInterval','TreatmentIntake','TreatmentDraft','TreatmentTabletConfig']);
export const CATEGORIES=Object.freeze({medication:'Medikament',supplement:'Supplement'});
export const INTAKE_STATES=Object.freeze({taken:'Einnahme berichtet',skipped:'Nicht eingenommen berichtet',unknown:'Unbekannt berichtet'});
export const ref=r=>({id:r.id,revision:r.revision});
export const normal=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('de');
const keys=(p,k)=>p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).sort().join(',')===k.split(',').sort().join(',');
const txt=(x,n,required=false)=>typeof x==='string'&&x.length<=n&&(!required||!!x.trim());
export const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const dose=v=>typeof v==='string'&&/^\d{1,12}(?:\.\d{1,9})?$/.test(v)&&Number(v)>0;
// Original tablet fractions may be captured exactly; eligibility is checked separately by amount analysis.
const reportedAmount=(v,unit)=>dose(v)||(['Tablette','Tabletten'].includes(unit)&&typeof v==='string'&&/^[1-9]\d{0,2}\/[1-9]\d?$/.test(v));
const pair=(a,b)=>a===null&&b===null||validDay(a)&&validDay(b)&&a<=b;
const latest=rs=>[...new Map(rs.map(x=>[x.id,x])).values()];
const source=(prior,r,id,kind)=>{
 const f=r.sourceRefs.find(x=>x.id===id),s=f&&prior.find(x=>x.id===f.id&&x.revision===f.revision&&x.kind===kind&&x.subjectId===r.subjectId&&x.dataClass===r.dataClass&&x.payload.treatmentSchema===1);
 if(!s)throw Error('Ungültige Therapiequelle');return s;
};
export function intervalPrecision(p){
 if(p.startEarliest===null)return 'unknown';
 return p.startEarliest!==p.startLatest||p.endEarliest!==p.endLatest?'range':'exact-day';
}
// Half-open calendar-day range: absence of exact bounds never implies certainty.
export function intervalMatch(p,day){
 if(!validDay(day))return 'unknown';
 if(p.startEarliest!==null&&day<p.startEarliest||p.endLatest!==null&&day>=p.endLatest)return 'outside';
 if(p.startLatest!==null&&day>=p.startLatest&&(p.endEarliest===null||day<p.endEarliest))return 'certain';
 return 'possible';
}
export const intakeInstant=p=>observedAt({...p.at,mood:3,note:''});
export function validateTreatmentEntity(r,prior){
 if(!TREATMENT_KINDS.includes(r.kind))return;
 const p=r.payload,prev=prior.findLast(x=>x.id===r.id);
 // generic pre-AP technical interval records stay readable but never enter the domain views
 if(r.kind==='TreatmentInterval'&&p.treatmentSchema===undefined&&!prev?.payload.treatmentSchema)return;
 if(p.treatmentSchema!==1||r.dataClass!=='synthetic'||prev&&prev.payload.treatmentSchema!==1)throw Error('Versionierter synthetischer Therapievertrag erforderlich');
 const scope=latest(prior.filter(x=>x.subjectId===r.subjectId&&x.dataClass===r.dataClass&&x.payload.treatmentSchema===1));
 if(r.kind==='TreatmentDraft'){
  if(!keys(p,'treatmentSchema,editor,mode,target,fields,status')||!Object.hasOwn(DRAFT_FIELDS,p.editor)||!['new','edit','change'].includes(p.mode)||p.mode==='change'&&p.editor!=='plan'||!['pending','cleared'].includes(p.status)||(!prev&&p.status!=='pending')||prev&&prev.payload.editor!==p.editor||!keys(p.fields,p.status==='cleared'?'':DRAFT_FIELDS[p.editor].join(','))||Object.values(p.fields).some(v=>typeof v!=='string'||v.length>10000)||p.status==='cleared'&&p.target!==null||p.mode==='new'&&p.target!==null||p.status==='pending'&&p.mode!=='new'&&!p.target)throw Error('Ungültiger Therapieentwurf');
  const kinds={product:'TreatmentProduct',plan:'TreatmentInterval',intake:'TreatmentIntake'};
  if(p.target){if(!keys(p.target,'id,revision')||!Number.isInteger(p.target.revision)||!prior.some(x=>x.id===p.target.id&&x.revision===p.target.revision&&x.subjectId===r.subjectId&&x.dataClass===r.dataClass&&x.kind===kinds[p.editor]&&x.payload.treatmentSchema===1)||JSON.stringify(r.sourceRefs)!==JSON.stringify([p.target]))throw Error('Ungültiges Entwurfsziel');}
  else if(r.sourceRefs.length)throw Error('Ungültige Entwurfsquellen');
  if(scope.some(x=>x.kind===r.kind&&x.id!==r.id&&x.payload.editor===p.editor))throw Error('Entwurf existiert bereits');
 }else if(r.kind==='TreatmentTabletConfig'){
  if(!keys(p,'treatmentSchema,productId,effectiveFrom,strength,unit,divisors,source,sourceVersion,verifiedOn,status')||!validDay(p.effectiveFrom)||!dose(p.strength)||!amountUnits.includes(p.unit)||!validDivisors(p.divisors)||!txt(p.source,1000,true)||!txt(p.sourceVersion,200,true)||!validDay(p.verifiedOn)||!['confirmed','withdrawn'].includes(p.status)||(!prev&&p.status!=='confirmed')||r.sourceRefs.length!==1)throw Error('Ungültige belegte Tablettenkonfiguration');
  const product=source(prior,r,p.productId,'TreatmentProduct');
  if(!product.payload.substance.trim()||!product.payload.form.trim())throw Error('Belegte Präparatidentität erforderlich');
  if(prev&&(p.productId!==prev.payload.productId||p.effectiveFrom!==prev.payload.effectiveFrom||JSON.stringify(r.sourceRefs)!==JSON.stringify(prev.sourceRefs)))throw Error('Konfigurationsidentität unveränderlich');
  if(scope.some(x=>x.kind===r.kind&&x.id!==r.id&&x.payload.productId===p.productId&&x.payload.effectiveFrom===p.effectiveFrom&&JSON.stringify(x.sourceRefs)===JSON.stringify(r.sourceRefs)))throw Error('Konfiguration für Produktrevision und Datum existiert bereits');
 }else if(r.kind==='TreatmentProduct'){
  if(!keys(p,'treatmentSchema,category,name,substance,form,notes')||!Object.hasOwn(CATEGORIES,p.category)||!txt(p.name,120,true)||!txt(p.substance,200)||!txt(p.form,100)||!txt(p.notes,1000)||r.sourceRefs.length)throw Error('Ungültiges Präparat');
  if(scope.some(x=>x.kind===r.kind&&x.id!==r.id&&productKey(x.payload)===productKey(p)))throw Error('Präparat bereits vorhanden');
 }else if(r.kind==='TreatmentInterval'){
  if(!keys(p,'treatmentSchema,productId,origin,status,startEarliest,startLatest,endEarliest,endLatest,datePrecision,dosePerIntake,unit,intakesPerWeek,schedule,notes,cycle,predecessorId')||p.origin!=='reported'||!['planned','withdrawn'].includes(p.status)||(!prev&&p.status!=='planned')||!pair(p.startEarliest,p.startLatest)||!pair(p.endEarliest,p.endLatest)||p.datePrecision!==intervalPrecision(p)||p.startLatest!==null&&p.endEarliest!==null&&p.startLatest>=p.endEarliest||!(p.dosePerIntake===null&&p.unit===''||reportedAmount(p.dosePerIntake,p.unit)&&txt(p.unit,80,true))||!(p.intakesPerWeek===null||Number.isSafeInteger(p.intakesPerWeek)&&p.intakesPerWeek>0&&p.intakesPerWeek<=1000)||!txt(p.schedule,500)||!txt(p.notes,2000)||!validCycle(p.cycle,validDay,reportedAmount)||p.cycle!==null&&(p.startEarliest===null||p.startEarliest!==p.startLatest||p.cycle.anchor>p.startEarliest)||r.sourceRefs.length!==(p.predecessorId===null?1:2))throw Error('Ungültiges Planintervall, Menge, Einheit oder Datumsgrenzen');
  if(p.status==='planned'&&scope.some(x=>x.kind===r.kind&&x.id!==r.id&&Object.keys(p).every(k=>JSON.stringify(x.payload[k])===JSON.stringify(p[k]))))throw Error('Identisches Planintervall existiert bereits');
  source(prior,r,p.productId,'TreatmentProduct');if(prev&&(p.productId!==prev.payload.productId||p.predecessorId!==prev.payload.predecessorId))throw Error('Intervallidentität unveränderlich');
  if(p.predecessorId!==null){const old=source(prior,r,p.predecessorId,'TreatmentInterval');if(old.id===r.id||old.payload.productId!==p.productId||old.payload.endEarliest!==p.startEarliest||old.payload.endLatest!==p.startLatest||p.startEarliest===null||p.startEarliest!==p.startLatest)throw Error('Ungültige Änderungskette');if(scope.some(x=>x.kind===r.kind&&x.id!==r.id&&x.payload.predecessorId===p.predecessorId))throw Error('Nachfolgeintervall existiert bereits');}

 }else{
  if(!keys(p,'treatmentSchema,productId,intervalId,origin,status,state,at,amount,unit,notes')||p.origin!=='reported'||!['confirmed','withdrawn'].includes(p.status)||(!prev&&p.status!=='confirmed')||!Object.hasOwn(INTAKE_STATES,p.state)||!txt(p.notes,2000)||!(p.amount===null&&p.unit===''||p.state==='taken'&&reportedAmount(p.amount,p.unit)&&txt(p.unit,80,true)))throw Error('Ungültige berichtete Einnahme');
  if(!keys(p.at,'date,time,offsetMinutes'))throw Error('Ungültiger Zeitbezug');
  validateDailyInput({...p.at,mood:3,note:''},true);if(Date.parse(intakeInstant(p))>Date.parse(r.recordedAt))throw Error('Berichtete Einnahme liegt in der Zukunft');
  source(prior,r,p.productId,'TreatmentProduct');
  if(p.intervalId!==null){const plan=source(prior,r,p.intervalId,'TreatmentInterval');if(plan.payload.productId!==p.productId||plan.payload.status!=='planned'||intervalMatch(plan.payload,p.at.date)==='outside')throw Error('Plan passt nicht zum Einnahmedatum oder Präparat');}
  if(r.sourceRefs.length!==(p.intervalId===null?1:2)||prev&&p.productId!==prev.payload.productId)throw Error('Ungültige Einnahmequellen');
  if(p.status==='confirmed'&&scope.some(x=>x.kind===r.kind&&x.id!==r.id&&x.payload.status==='confirmed'&&x.payload.productId===p.productId&&intakeInstant(x.payload)===intakeInstant(p)))throw Error('Einnahmezeit bereits dokumentiert – vorhandenen Eintrag prüfen');
 }
}
export const DRAFT_FIELDS=Object.freeze({product:['category','name','substance','form','product-notes'],plan:['plan-product','start-a','start-b','end-a','end-b','dose','unit','frequency','schedule','plan-notes','cycle-anchor','cycle-days','cycle-rows'],intake:['intake-product','intake-plan','intake-date','intake-time','intake-offset','intake-state','amount','actual-unit','intake-notes']});
export const productKey=p=>[p.category,normal(p.name),normal(p.substance),normal(p.form)].join('\u0000');
