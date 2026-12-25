import {SYMPTOM_KINDS,normalized,ref,isObservation,episodeObservations,episodeEnd,timeInstant} from './contracts.js';
const cmd=(kind,sid,p,refs=[],old=null)=>({type:old?'reviseEntity':'createEntity',kind,subjectId:sid,dataClass:'synthetic',payload:{symptomSchema:1,...p},sourceRefs:refs,...(old?{id:old.id,expectedEntityRevision:old.revision}:{})});
export async function readSymptoms(s,sid){
 const all=(await Promise.all(SYMPTOM_KINDS.map(k=>s.entities(sid,'synthetic',k)))).flat().filter(x=>x.payload.symptomSchema===1);
 return {catalog:all.filter(x=>x.kind==='SymptomCatalogEntry'),episodes:all.filter(x=>x.kind==='SymptomEpisode'),observations:all.filter(x=>x.kind==='SymptomObservation'),priorities:all.filter(x=>x.kind==='DailyPriority')};
}
function requireRecord(list,id,old=null){const r=list.find(x=>x.id===id);if(!r||old&&r.revision!==old.revision)throw Error('Symptom-/Revisionskonflikt');return r;}
export async function saveCatalog(s,sid,input,expected,old=null){
 const m=await readSymptoms(s,sid),p={name:input.name.trim().replace(/\s+/g,' '),category:input.category.trim(),description:input.description.trim(),favorite:input.favorite};
 const duplicate=m.catalog.find(r=>normalized(r.payload.name)===normalized(p.name)&&r.id!==old?.id);
 if(duplicate){if(old)throw Error('Katalogeintrag bereits vorhanden');return duplicate;}
 if(old)requireRecord(m.catalog,old.id,old);
 return s.commit(cmd('SymptomCatalogEntry',sid,p,[],old),expected);
}
export async function saveEpisode(s,sid,input,expected,old=null,confirmation){
 if(confirmation!=='BESTÄTIGEN')throw Error('Episode ausdrücklich bestätigen');
 const m=await readSymptoms(s,sid),cat=requireRecord(m.catalog,input.catalogId),previous=input.previousId?requireRecord(m.episodes,input.previousId):null;
 if(old)requireRecord(m.episodes,old.id,old);
 const p={catalogId:cat.id,label:input.label.trim()||cat.payload.name,description:input.description,body:input.body,trigger:input.trigger,start:input.start,previousId:previous?.id??null};
 return s.commit(cmd('SymptomEpisode',sid,p,[ref(cat),...(previous?[ref(previous)]:[])],old),expected);
}
export async function saveObservation(s,sid,input,expected,old=null,confirmation){
 if(confirmation!=='BESTÄTIGEN')throw Error('Beobachtung ausdrücklich bestätigen');
 const m=await readSymptoms(s,sid),cat=requireRecord(m.catalog,input.catalogId),ep=input.episodeId?requireRecord(m.episodes,input.episodeId):null;
 if(old)requireRecord(m.observations,old.id,old);
 const p={catalogId:cat.id,episodeId:ep?.id??null,label:input.label.trim()||ep?.payload.label||cat.payload.name,at:input.at,body:input.body,trigger:input.trigger,note:input.note,change:input.change,intensity:input.intensity,factor:input.factor,status:'confirmed'};
 return s.commit(cmd('SymptomObservation',sid,p,[ref(cat),...(ep?[ref(ep)]:[])],old),expected);
}
export async function withdrawObservation(s,sid,old,expected,confirmation){
 if(confirmation!=='BESTÄTIGEN')throw Error('Entfernung ausdrücklich bestätigen');
 const current=requireRecord((await readSymptoms(s,sid)).observations,old.id,old);
 return s.commit(cmd('SymptomObservation',sid,{...current.payload,status:'withdrawn'},current.sourceRefs,current),expected);
}
export function daySymptoms(m,date){
 const observations=m.observations.filter(x=>isObservation(x)&&x.payload.at.date===date);
 const episodes=m.episodes.filter(e=>e.payload.start.date<=date&&(!episodeEnd(m.observations,e.id)||episodeEnd(m.observations,e.id).payload.at.date>=date)).map(e=>({record:e,end:episodeEnd(m.observations,e.id),today:episodeObservations(m.observations,e.id).filter(o=>o.payload.at.date===date)}));
 const stored=m.priorities.find(x=>x.payload.date===date)??null;
 const ranked=stored?stored.payload.ordered.map(r=>observations.find(o=>o.id===r.id)).filter(Boolean):[];
 const order=[...ranked,...observations.filter(o=>!ranked.some(r=>r.id===o.id))];
 const fresh=!!stored&&JSON.stringify(order.map(ref))===JSON.stringify(stored.payload.ordered)&&order.length===observations.length;
 return {episodes,observations,order,stored,fresh};
}
export async function savePriority(s,sid,date,ids,expected,old=null,confirmation){
 if(confirmation!=='BESTÄTIGEN')throw Error('Tagesrangfolge ausdrücklich bestätigen');
 const m=await readSymptoms(s,sid),d=daySymptoms(m,date);
 if((d.stored?.id??null)!==(old?.id??null)||(d.stored?.revision??null)!==(old?.revision??null))throw Error('Tagesrangfolge geändert');
 const refs=ids.map(id=>ref(requireRecord(d.observations,id)));
 return s.commit(cmd('DailyPriority',sid,{date,model:'TW-DAILY-WEIGHTED@1.0',ordered:refs},refs,old),expected);
}
// Only neutral input contract for later AP-04.01 calculation extension; no computed day value.
export function weightedInput(m,date){
 const d=daySymptoms(m,date);
 if(!d.fresh||!d.order.length||d.order.some(o=>o.payload.factor===null))return {ready:false,reason:'Rangfolge oder subjektiver Faktor fehlt/ist veraltet'};
 return {ready:true,model:'TW-DAILY-WEIGHTED',version:'1.0',date,rankRevision:ref(d.stored),inputs:d.order.map((o,i)=>({observation:ref(o),rank:i+1,factor:o.payload.factor}))};
}
