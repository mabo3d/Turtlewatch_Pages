import {readWeighted,confirmationCurrent,validValue} from '../daily/weighted.js';
import {validDay} from '../treatment/contracts.js';
import {listDaily,summaryCurrent} from '../daily/daily.js';
import {MOOD_LABELS} from '../daily/contracts.js';
import {readSymptoms,daySymptoms} from '../symptoms/store.js';
import {queryObservations} from '../lab/manual.js';
import {readTreatment,treatmentAt} from '../treatment/store.js';
import {readContext,contextForDay} from '../context/store.js';
import {CATEGORIES} from '../context/contracts.js';
// D030 display only; never round the persisted/analysis value.
export function weightedSmileStage(value){if(!validValue(value))throw Error('Ungültiger Dezimalwert');const cents=Number(value.replace('.',''));return Math.floor((cents+50)/100);}
export const VIEWS=['month','week','day'];
const utc=d=>new Date(d+'T00:00:00Z'),iso=d=>d.toISOString().slice(0,10);
export function plusDays(d,n){if(!validDay(d))throw Error('Ungültiges Datum');const x=utc(d);x.setUTCDate(x.getUTCDate()+n);const out=iso(x);if(!validDay(out))throw Error('Datumsgrenze erreicht');return out;}
export function weekStart(d){return plusDays(d,-((utc(d).getUTCDay()+6)%7));}
export function weekNumber(d){const thursday=plusDays(weekStart(d),3),year=thursday.slice(0,4);return {year:Number(year),week:1+Math.round((utc(weekStart(d))-utc(weekStart(year+'-01-04')))/604800000)};}
export function moveDate(d,view,n){if(!validDay(d)||!VIEWS.includes(view)||![-1,1].includes(n))throw Error('Ungültige Kalendernavigation');if(view!=='month')return plusDays(d,n*(view==='week'?7:1));const x=utc(d),day=x.getUTCDate();x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+n);const last=new Date(+x);last.setUTCMonth(last.getUTCMonth()+1,0);x.setUTCDate(Math.min(day,last.getUTCDate()));return iso(x);}
export function periodDays(d,view){if(!validDay(d)||!VIEWS.includes(view))throw Error('Ungültige Kalenderansicht');if(view==='day')return [d];const start=weekStart(view==='month'?d.slice(0,7)+'-01':d);if(view==='week')return Array.from({length:7},(_,i)=>plusDays(start,i));const x=utc(d);x.setUTCMonth(x.getUTCMonth()+1,0);const end=plusDays(weekStart(iso(x)),6),n=Math.round((utc(end)-utc(start))/86400000)+1;return Array.from({length:n},(_,i)=>plusDays(start,i));}
export async function readCalendar(s,sid){const before=await s.revision();const [daily,symptoms,labs,treatment,context,weighted]=await Promise.all([listDaily(s,sid),readSymptoms(s,sid),queryObservations(s,sid),readTreatment(s,sid),readContext(s,sid),readWeighted(s,sid)]);if(await s.revision()!==before)throw Error('Bestand geändert – Profil erneut öffnen');return {daily,symptoms,labs,treatment,context,weighted};}
const text=(...xs)=>xs.filter(x=>x!==null&&x!==undefined&&x!=='').join(' · ');
const item=(category,name,record,details)=>({category,name,id:record.id,revision:record.revision,details:details.filter(Boolean)});
export function calendarDay(m,day,today){
 const future=day>today,mood=m.daily.summaries.find(r=>r.payload.input.date===day),fresh=!!mood&&summaryCurrent(mood,m.daily.observations);
 const confirmed=m.weighted?.confirmations.find(r=>r.payload.date===day),weightedFresh=!!confirmed&&confirmationCurrent(confirmed,m.weighted,m.symptoms);
 const symptoms=daySymptoms(m.symptoms,day),active=future?[]:symptoms.episodes,entries=[];
 if(confirmed&&!future)entries.push(item('Allgemeines Wohlbefinden','Tageswert TW-DAILY-WEIGHTED',confirmed,[confirmed.payload.value.replace('.',','),({accepted:'Vorschlag angenommen',corrected:'Korrigiert',manual:'Manuell'}[confirmed.payload.mode]),weightedFresh?'Bestätigt, Quellen aktuell':'Veraltet – erneut bestätigen',confirmed.payload.reason,'Medizinisches Potenzial: nicht bewertet']));
 if(mood&&!future)entries.push(item('Allgemeines Wohlbefinden','Tagesbewertung',mood,[MOOD_LABELS[mood.payload.input.mood-1],confirmed?'Historische Altbewertung D022 – nicht als aktueller Tageswert verwendet':fresh?'Bestätigter bisheriger Tageswert (Altmodell D022)':'Veraltet – erneut bestätigen',mood.payload.input.note]));
 if(!future)for(const r of m.daily.observations.filter(r=>r.payload.input.date===day)){const p=r.payload.input;entries.push(item('Allgemeines Wohlbefinden','Einzelbewertung',r,[MOOD_LABELS[p.mood-1],p.time,p.note]));}
 for(const a of active){const r=a.record,p=r.payload;entries.push(item('Fortlaufende Beschwerden',p.label,r,[text('Beginn',p.start.date,p.start.time),a.end?text('Ende',a.end.payload.at.date,a.end.payload.at.time):'Offene Episode',p.body,p.description,p.trigger]));}
 if(!future)for(const r of symptoms.observations){const p=r.payload,cat=m.symptoms.catalog.find(x=>x.id===p.catalogId)?.payload.category;entries.push(item(cat||'Beobachtungen',p.label,r,[p.at.time,text('Zustand',p.change),p.intensity===null?'Intensität nicht erhoben':text('Intensität',p.intensity),p.factor===null?'Wohlfühl-Faktor nicht erhoben':text('Wohlfühl-Faktor',p.factor),p.body,p.trigger,p.note]));}
 if(!future)for(const r of m.labs.filter(r=>['exact-day','exact-time','estimated'].includes(r.datePrecision)&&r.collectedAt?.slice(0,10)===day))entries.push(item('Blutwerte',r.rawLabel,r,[[r.rawValue,r.rawUnit].filter(Boolean).join(' '),r.datePrecision==='estimated'?'Geschätztes Entnahmedatum – möglicher Bezug':text('Entnahme',r.collectedAt),r.method,r.sampleType]));
 const tr=treatmentAt(m.treatment,day);for(const {record:r,match,cycle} of tr.plans){const p=r.payload,product=m.treatment.products.find(x=>x.id===p.productId)?.payload;if(!product)continue;entries.push(item(product.category==='supplement'?'Supplementierung':'Medikation',product.name,r,[match==='certain'?'Dokumentiertes Planintervall':'Mögliches/unsicheres Planintervall',cycle?cycle.slots.length?cycle.slots.map(s=>text(s.time,s.amount,s.unit)).join('; '):'Geplanter freier Tag':text(p.dosePerIntake,p.unit,p.schedule),p.notes]));}
 if(!future)for(const r of tr.intakes){const p=r.payload,product=m.treatment.products.find(x=>x.id===p.productId)?.payload;if(!product)continue;entries.push(item(product.category==='supplement'?'Supplementierung':'Medikation',product.name,r,[text('Berichtete Einnahme',p.at.time,p.state),text(p.amount,p.unit),p.notes]));}
 if(!future)for(const {record:r,match} of contextForDay(m.context,day)){if(match==='unknown')continue;const p=r.payload.input;entries.push(item(CATEGORIES[p.category],p.label,r,[match==='possible'?'Möglicher Tagesbezug':'Dokumentiert',text(p.value,p.unit),p.method,p.source,p.note]));}
 return {day,future,mood:!future&&!confirmed&&fresh?mood.payload.input.mood:null,weightedValue:!future&&weightedFresh?confirmed.payload.value:null,weightedMood:!future&&weightedFresh?weightedSmileStage(confirmed.payload.value):null,stale:!future&&(confirmed?!weightedFresh:!!mood&&!fresh),episodes:active.map(x=>({id:x.record.id,label:x.record.payload.label})),entries};
}
export function unassignedCount(m){return m.labs.filter(x=>!x.collectedAt||x.datePrecision==='unknown').length+m.context.events.filter(x=>x.payload.status==='confirmed'&&x.payload.input.precision==='unknown').length;}
