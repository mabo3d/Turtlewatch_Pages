// AP-04.02: only synthetic user-reported observations, never medical rules.
import {validateDailyInput,observedAt} from '../daily/contracts.js';
export const SYMPTOM_KINDS=Object.freeze(['SymptomCatalogEntry','SymptomEpisode','SymptomObservation','DailyPriority']);
export const CHANGE_LABELS=Object.freeze({improved:'Verbessert',unchanged:'Unverändert',worsened:'Verschlechtert',resolved:'Beschwerdefrei'});
export const INTENSITY_LABELS=Object.freeze({mild:'Leicht',moderate:'Mittel',strong:'Stark'});
export const FACTOR_LABELS=Object.freeze(['Sehr negativ','Negativ','Neutral','Positiv','Sehr positiv']);
export const STARTER_LABELS=Object.freeze(['Erschöpfung','Kopfschmerzen','Konzentrationsprobleme','Muskelbeschwerden','Kälteempfindlichkeit','Schlafbeschwerden','Unruhe','Übelkeit']);
export const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('de');
export const ref=r=>({id:r.id,revision:r.revision});
const keys=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).sort().join(',')===k;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const txt=(v,n,req=false)=>typeof v==='string'&&v.length<=n&&(!req||!!v.trim());
const dayValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
export function validateTime(t,recordedAt){if(!keys(t,'date,offsetMinutes,time'))throw Error('Ungültiger Zeitbezug');validateDailyInput({...t,mood:3,note:''},true);if(Date.parse(observedAt({...t,mood:3,note:''}))>Date.parse(recordedAt))throw Error('Beobachtungszeit liegt in der Zukunft');}
export function timeInstant(t){return observedAt({...t,mood:3,note:''});}
const current=(records)=>[...new Map(records.map(r=>[r.id,r])).values()];
const scoped=(records,r)=>current(records.filter(x=>x.subjectId===r.subjectId&&x.dataClass===r.dataClass&&x.payload.symptomSchema===1));
const source=(prior,r,id,kind)=>{const a=r.sourceRefs.find(x=>x.id===id);const s=a&&prior.find(x=>x.id===a.id&&x.revision===a.revision&&x.kind===kind&&x.subjectId===r.subjectId&&x.payload.symptomSchema===1);if(!s)throw Error('Ungültige Symptomquelle');return s;};
export const isObservation=r=>r.kind==='SymptomObservation'&&r.payload.symptomSchema===1&&r.payload.status==='confirmed';
export function episodeObservations(records,id){return records.filter(x=>isObservation(x)&&x.payload.episodeId===id).sort((a,b)=>timeInstant(a.payload.at).localeCompare(timeInstant(b.payload.at))||a.recordedAt.localeCompare(b.recordedAt));}
export function episodeEnd(records,id){return episodeObservations(records,id).find(x=>x.payload.change==='resolved')??null;}
function validateEpisodeTimeline(ep,records){
 const list=episodeObservations(records,ep.id),start=timeInstant(ep.payload.start);
 if(list.some(x=>timeInstant(x.payload.at)<start))throw Error('Beobachtung vor Episodenbeginn');
 const ends=list.filter(x=>x.payload.change==='resolved');
 if(ends.length>1||ends.length&&ends[0].id!==list.at(-1).id)throw Error('Beschwerden nach Abschluss – zuerst Verlauf korrigieren');
}
export function validateSymptomEntity(r,prior){
 if(!SYMPTOM_KINDS.includes(r.kind))return;
 const prev=prior.findLast(x=>x.id===r.id),p=r.payload;
 if(p.symptomSchema===undefined&&r.kind==='SymptomEpisode'&&!prev?.payload.symptomSchema)return; // old generic test type remains readable
 if(p.symptomSchema!==1||r.dataClass!=='synthetic'||prev&&prev.payload.symptomSchema!==1)throw Error('Versionierter Symptomvertrag erforderlich');
 const latest=scoped(prior,r),all=[...latest.filter(x=>x.id!==r.id),r];
 if(r.kind==='SymptomCatalogEntry'){
  if(!keys(p,'category,description,favorite,name,symptomSchema')||!txt(p.name,100,true)||!txt(p.category,80)||!txt(p.description,1000)||typeof p.favorite!=='boolean'||r.sourceRefs.length)throw Error('Ungültiger Katalogeintrag');
  if(latest.some(x=>x.kind===r.kind&&x.id!==r.id&&normalized(x.payload.name)===normalized(p.name)))throw Error('Katalogeintrag bereits vorhanden');
 }else if(r.kind==='SymptomEpisode'){
  if(!keys(p,'body,catalogId,description,label,previousId,start,symptomSchema,trigger')||!txt(p.label,100,true)||!txt(p.body,150)||!txt(p.trigger,300)||!txt(p.description,1000))throw Error('Ungültige Episode');
  validateTime(p.start,r.recordedAt);source(prior,r,p.catalogId,'SymptomCatalogEntry');
  if(prev&&(p.catalogId!==prev.payload.catalogId||p.previousId!==prev.payload.previousId))throw Error('Episodenidentität unveränderlich');
  if(p.previousId!==null){const old=source(prior,r,p.previousId,'SymptomEpisode');if(old.id===r.id||old.payload.catalogId!==p.catalogId||timeInstant(old.payload.start)>timeInstant(p.start))throw Error('Ungültige frühere Episode');if(!prev){const end=episodeEnd(latest,old.id);if(!end||timeInstant(end.payload.at)>timeInstant(p.start))throw Error('Frühere Episode noch nicht abgeschlossen');}}
  if(r.sourceRefs.length!==(p.previousId?2:1))throw Error('Ungültige Episodenquellen');
  validateEpisodeTimeline(r,all);
 }else if(r.kind==='SymptomObservation'){
  if(!keys(p,'at,body,catalogId,change,episodeId,factor,intensity,label,note,status,symptomSchema,trigger')||!txt(p.label,100,true)||!txt(p.body,150)||!txt(p.trigger,300)||!txt(p.note,2000)||!['confirmed','withdrawn'].includes(p.status)||(!prev&&p.status!=='confirmed')||!(p.factor===null||Number.isInteger(p.factor)&&p.factor>=1&&p.factor<=5)||!(p.change===null||Object.hasOwn(CHANGE_LABELS,p.change))||!(p.intensity===null||Object.hasOwn(INTENSITY_LABELS,p.intensity)))throw Error('Ungültige Symptombeobachtung');
  validateTime(p.at,r.recordedAt);source(prior,r,p.catalogId,'SymptomCatalogEntry');
  if(prev&&(p.catalogId!==prev.payload.catalogId||p.episodeId!==prev.payload.episodeId))throw Error('Beobachtungsidentität unveränderlich');
  if(p.episodeId!==null){const ep=source(prior,r,p.episodeId,'SymptomEpisode');if(ep.payload.catalogId!==p.catalogId)throw Error('Fremde Episodenquelle');const currentEp=latest.find(x=>x.id===ep.id);validateEpisodeTimeline(currentEp,all);}
  if(r.sourceRefs.length!==(p.episodeId?2:1))throw Error('Ungültige Beobachtungsquellen');
 }else{
  if(!keys(p,'date,model,ordered,symptomSchema')||!dayValid(p.date)||p.model!=='TW-DAILY-WEIGHTED@1.0'||!Array.isArray(p.ordered)||!p.ordered.length||p.ordered.length>100||!equal(p.ordered,r.sourceRefs)||prev&&p.date!==prev.payload.date)throw Error('Ungültige Tagesrangfolge');
  if(latest.some(x=>x.kind==='DailyPriority'&&x.id!==r.id&&x.payload.date===p.date))throw Error('Tagesrangfolge existiert bereits');
  const ids=latest.filter(x=>isObservation(x)&&x.payload.at.date===p.date).map(x=>x.id+':'+x.revision).sort();
  if(!equal(ids,p.ordered.map(x=>x.id+':'+x.revision).sort()))throw Error('Tagesrangfolge unvollständig oder veraltet');
 }
}
