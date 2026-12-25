import {validateDailyInput,localInput,observedAt} from './contracts.js';
const ref=r=>({id:r.id,revision:r.revision});
const payload=(role,status,input,target=null)=>({dailySchema:1,role,status,input,target});
const command=(subjectId,p,old=null,newEntityId)=>({type:old?'reviseEntity':'createEntity',kind:'DailyEntry',subjectId,dataClass:'synthetic',payload:p,sourceRefs:p.target?[p.target]:[],...(old?{id:old.id,expectedEntityRevision:old.revision}:newEntityId?{newEntityId}:{})});
async function records(s,id){return (await s.entities(id,'synthetic','DailyEntry')).filter(r=>r.payload.dailySchema===1);}
export async function listDaily(s,id){
 const all=await records(s,id);
 return {summaries:all.filter(r=>r.payload.role==='day-summary'),drafts:all.filter(r=>r.payload.role==='draft'&&r.payload.status==='pending'),observations:all.filter(r=>r.payload.role==='observation').sort((a,b)=>observedAt(b.payload.input).localeCompare(observedAt(a.payload.input))||b.recordedAt.localeCompare(a.recordedAt))};
}
export async function queryMoodObservations(s,id){return (await listDaily(s,id)).observations;}
export async function createDailyDraft(s,id,expected,target=null,input=localInput()){
 const {drafts,observations}=await listDaily(s,id);
 if(target){const t=observations.find(x=>x.id===target.id&&x.revision===target.revision);if(!t)throw Error('Beobachtungsrevision geändert');const existing=drafts.find(x=>x.payload.target?.id===t.id);if(existing){if(existing.payload.target.revision!==t.revision)throw Error('Veralteter Korrekturentwurf; verwerfen und neu beginnen');return existing;}input=t.payload.input;}
 return s.commit(command(id,payload('draft','pending',validateDailyInput(input),target)),expected);
}
export async function saveDailyDraft(s,id,draft,input,expected){
 const p=validateDailyInput(input),current=(await listDaily(s,id)).drafts.find(x=>x.id===draft.id&&x.revision===draft.revision);
 if(!current)throw Error('Entwurfsrevision geändert');
 if(await s.revision()!==expected)throw Error('Repository-Revisionskonflikt');
 if(JSON.stringify(p)===JSON.stringify(current.payload.input))return current;
 return s.commit(command(id,payload('draft','pending',p,current.payload.target),current),expected);
}
export async function discardDailyDraft(s,id,draft,expected){
 const current=(await listDaily(s,id)).drafts.find(x=>x.id===draft.id&&x.revision===draft.revision);if(!current)throw Error('Entwurfsrevision geändert');
 return s.commit(command(id,{...current.payload,status:'discarded'},current),expected);
}
export async function confirmDailyDraft(s,id,draft,expected,confirmation){
 if(confirmation!=='BESTÄTIGEN')throw Error('Ausdrückliche Bestätigung erforderlich');
 const {drafts,observations}=await listDaily(s,id),d=drafts.find(x=>x.id===draft.id&&x.revision===draft.revision);
 if(!d)throw Error('Entwurfsrevision geändert');
 const input=validateDailyInput(d.payload.input,true),target=d.payload.target;
 if(Date.parse(observedAt(input))>Date.now())throw Error('Beobachtungszeit liegt in der Zukunft');
 const old=target?observations.find(x=>x.id===target.id&&x.revision===target.revision):null;
 if(target&&!old)throw Error('Beobachtungsrevision geändert');
 const nextRef={id:old?.id??crypto.randomUUID(),revision:(old?.revision??0)+1};
 const [observation]=await s.commitBatch([command(id,payload('observation','confirmed',input),old,nextRef.id),command(id,payload('draft','applied',input,nextRef),d)],expected);
 return observation;
}

export function summaryCurrent(summary,observations){
 const refs=observations.filter(o=>o.payload.input.date===summary.payload.input.date).map(o=>o.id+':'+o.revision).sort();
 return JSON.stringify(refs)===JSON.stringify(summary.sourceRefs.map(o=>o.id+':'+o.revision).sort());
}
export async function confirmDaySummary(s,id,date,mood,note,expected,expectedRecord,confirmation){
 if(confirmation!=='TAGESWERT BESTÄTIGEN')throw Error('Tageswert ausdrücklich bestätigen');
 const input=validateDailyInput({date,time:'',offsetMinutes:null,mood,note});
 if(date>localInput().date)throw Error('Zukünftiger Tag nicht zulässig');
 if(!date||mood===null)throw Error('Datum und Bewertung erforderlich');
 const {summaries,observations}=await listDaily(s,id),old=summaries.find(x=>x.payload.input.date===date);
 if((old?.id??null)!==(expectedRecord?.id??null)||(old?.revision??null)!==(expectedRecord?.revision??null))throw Error('Tageswert-Revisionskonflikt');
 const refs=observations.filter(x=>x.payload.input.date===date).map(ref);
 if(!refs.length)throw Error('Keine bestätigte Einzelbeobachtung für diesen Tag');
 return s.commit({...command(id,payload('day-summary','confirmed',input),old),sourceRefs:refs},expected);
}
