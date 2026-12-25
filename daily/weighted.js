// Confirmed technical model D023/D024. No medical rule or imputation.
import {validDay} from '../treatment/contracts.js';
import {localInput} from './contracts.js';
import {isObservation,ref} from '../symptoms/contracts.js';
export const MODEL='TW-DAILY-WEIGHTED',VERSION='1.0';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),latest=rs=>[...new Map(rs.map(r=>[r.id,r])).values()],sorted=rs=>rs.slice().sort((a,b)=>a.id.localeCompare(b.id));
const keys=(p,ks)=>p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).sort().join(',')===ks.split(',').sort().join(',');
const factor=f=>Number.isInteger(f)&&f>=1&&f<=5;
export const validValue=v=>typeof v==='string'&&/^(?:[1-4]\.\d{2}|5\.00)$/.test(v);
export function calculateWeighted(factors){
 if(!Array.isArray(factors)||!factors.length||factors.length>100||Array.from(factors).some(f=>!factor(f)))throw Error('Ungültiger oder fehlender Wohlfühl-Faktor');
 const n=factors.length,weights=factors.map((_,i)=>n-i),denominator=n*(n+1)/2,numerator=factors.reduce((a,f,i)=>a+f*weights[i],0);
 // Integer calculation, half-up once at the hundredth; no floating-point rounding of weights.
 const hundredths=Math.floor((200*numerator+denominator)/(2*denominator));
 return {n,weights,numerator,denominator,value:(hundredths/100).toFixed(2)};
}
export function snapshot(symptoms,date,exclusions=[]){
 if(!validDay(date)||!Array.isArray(exclusions)||exclusions.length>100)throw Error('Ungültige Datumsauswahl/Ausschlussliste');
 const obs=sorted(symptoms.observations.filter(r=>isObservation(r)&&r.payload.at.date===date));
 if(obs.length>100)throw Error('Mehr als 100 Beobachtungen: Tageswert nicht technisch verarbeitbar');
 const rank=symptoms.priorities.find(r=>r.payload.date===date),refs=obs.map(ref),rankFresh=!!rank&&equal(sorted(rank.payload.ordered),refs);
 const excluded=new Map();
 for(const x of exclusions){if(!keys(x,'observation,reason')||typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>300||!obs.some(o=>equal(ref(o),x.observation))||excluded.has(x.observation.id))throw Error('Ausschluss benötigt aktuelle Beobachtung und Begründung');excluded.set(x.observation.id,x.reason.trim());}
 const excludedRows=obs.filter(o=>excluded.has(o.id)).map(o=>({observation:ref(o),reason:excluded.get(o.id)}));
 const ordered=rankFresh?rank.payload.ordered.map(x=>obs.find(o=>o.id===x.id)):[],included=ordered.filter(o=>!excluded.has(o.id)),issues=[];
 if(!obs.length)issues.push('NO_OBSERVATIONS');
 if(!rankFresh)issues.push('RANK_MISSING_OR_STALE');
 if(rankFresh&&!included.length)issues.push('NO_ELIGIBLE_OBSERVATIONS');
 if(included.some(o=>!factor(o.payload.factor)))issues.push('FACTOR_MISSING');
 const entries=included.map((o,i)=>({observation:ref(o),rank:i+1,factor:o.payload.factor,weight:included.length-i}));
 return {model:MODEL,version:VERSION,date,candidates:refs,rankRevision:rankFresh?ref(rank):null,exclusions:excludedRows,entries,quality:issues.length?'blocked':'ready',issues,result:issues.length?null:calculateWeighted(entries.map(x=>x.factor)),medicalRisk:'not-assessed'};
}
export const proposalRefs=p=>p.rankRevision?[p.rankRevision]:p.candidates;
const scoped=(rs,r)=>latest(rs.filter(x=>x.subjectId===r.subjectId&&x.dataClass===r.dataClass));
const symptomModel=rs=>({observations:rs.filter(x=>x.kind==='SymptomObservation'),priorities:rs.filter(x=>x.kind==='DailyPriority')});
function checkUnique(r,prior){const old=prior.findLast(x=>x.id===r.id);if(old&&old.payload.date!==r.payload.date||prior.some(x=>x.kind===r.kind&&x.subjectId===r.subjectId&&x.payload.date===r.payload.date&&x.id!==r.id))throw Error('Tageswert-ID/Datum unveränderlich');}
export function validateWeightedEntity(r,prior){
 if(!['WeightedDayProposal','WeightedDayConfirmation'].includes(r.kind))return;
 const p=r.payload;if(r.dataClass!=='synthetic'||p.weightedSchema!==1||!validDay(p.date)||p.date>new Date(Date.parse(r.recordedAt)+14*3600000).toISOString().slice(0,10))throw Error('Ungültiger gewichteter Tagesvertrag');
 checkUnique(r,prior);const scope=scoped(prior,r),sy=symptomModel(scope);
 if(r.kind==='WeightedDayProposal'){
  if(!keys(p,'weightedSchema,date,snapshot')||!equal(p.snapshot,snapshot(sy,p.date,p.snapshot?.exclusions))||!equal(r.sourceRefs,proposalRefs(p.snapshot)))throw Error('Vorschlagsdaten/Quellen oder Formel nicht reproduzierbar');
 }else{
  if(!keys(p,'weightedSchema,date,proposal,mode,value,reason')||!['accepted','corrected','manual'].includes(p.mode)||!validValue(p.value)||typeof p.reason!=='string'||p.reason.length>500||!equal(r.sourceRefs,[p.proposal]))throw Error('Bestätigung ungültig');
  const q=scope.find(x=>x.kind==='WeightedDayProposal'&&equal(ref(x),p.proposal)&&x.payload.date===p.date);
  if(!q||!proposalCurrent(q,sy))throw Error('Vorschlag veraltet oder nicht vorhanden');
  const snap=q.payload.snapshot;
  if(p.mode==='accepted'&&(snap.quality!=='ready'||p.value!==snap.result.value)||p.mode==='corrected'&&(snap.quality!=='ready'||p.value===snap.result.value||!p.reason.trim())||p.mode==='manual'&&!p.reason.trim())throw Error('Bestätigungsart/Wert/Begründung ungültig');
 }
}
export function proposalCurrent(record,sy){try{return equal(record.payload.snapshot,snapshot(sy,record.payload.date,record.payload.snapshot.exclusions));}catch{return false;}}
export function confirmationCurrent(r,m,sy){const q=m.proposals.find(p=>p.payload.date===r.payload.date);return !!q&&equal(ref(q),r.payload.proposal)&&proposalCurrent(q,sy);}
export async function readWeighted(s,id){const [proposals,confirmations]=await Promise.all(['WeightedDayProposal','WeightedDayConfirmation'].map(k=>s.entities(id,'synthetic',k)));return {proposals,confirmations};}
const command=(sid,kind,payload,sourceRefs,old)=>({type:old?'reviseEntity':'createEntity',kind,subjectId:sid,dataClass:'synthetic',payload:{weightedSchema:1,...payload},sourceRefs,...(old?{id:old.id,expectedEntityRevision:old.revision}:{})});
async function current(s,id,rev){if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');const [m,obs,ranks]=await Promise.all([readWeighted(s,id),s.entities(id,'synthetic','SymptomObservation'),s.entities(id,'synthetic','DailyPriority')]);if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');return {m,sy:{observations:obs,priorities:ranks}};}
export async function saveWeightedProposal(s,id,date,exclusions,rev){if(date>localInput().date)throw Error('Zukünftiger Tag nicht zulässig');const {m,sy}=await current(s,id,rev),snap=snapshot(sy,date,exclusions),old=m.proposals.find(r=>r.payload.date===date);
 if(old&&equal(old.payload.snapshot,snap))return old;
 return s.commit(command(id,'WeightedDayProposal',{date,snapshot:snap},proposalRefs(snap),old),rev);
}
export async function confirmWeighted(s,id,proposal,mode,value,reason,rev,confirmation){
 if(confirmation!=='TAGESWERT BESTÄTIGEN')throw Error('Tageswert ausdrücklich bestätigen');
 const {m,sy}=await current(s,id,rev),q=m.proposals.find(x=>equal(ref(x),proposal));
 if(!q||!proposalCurrent(q,sy))throw Error('Vorschlag veraltet – erneut berechnen');
 const date=q.payload.date,old=m.confirmations.find(r=>r.payload.date===date);
 return s.commit(command(id,'WeightedDayConfirmation',{date,proposal,mode,value,reason},[proposal],old),rev);
}
