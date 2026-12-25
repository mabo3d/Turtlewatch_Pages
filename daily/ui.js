import {initWeighted} from './weighted-ui.js';
import {readWeighted} from './weighted.js';
import {initSymptoms} from '../symptoms/ui.js';
import {readSymptoms} from '../symptoms/store.js';
import {MOOD_LABELS,localInput,observedAt} from './contracts.js';
import {listDaily,createDailyDraft,saveDailyDraft,discardDailyDraft,confirmDailyDraft,confirmDaySummary,summaryCurrent} from './daily.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {setStatus} from '../ui/components.js';
const $=key=>document.getElementById('dy-'+key);
const opt=(label,value)=>new Option(label,value);
const label=x=>x===null?'Nicht erhoben':MOOD_LABELS[x-1];
const describe=r=>{const p=r.payload.input;return p.date+' '+p.time+' · '+label(p.mood);};
export function initDaily(){
 let session=null,draft=null,repoRev=null,epoch=0,busy=false,timer=null,lastActivity=Date.now(),model=null;
 const status=(msg,state='neutral')=>setStatus($('status'),msg,state);
 const id=()=>$('profile').value;
 const check=g=>{if(g!==epoch||!session)throw Error('Sitzung beendet');};
 function fields(p){$('date').value=p.date;$('time').value=p.time;$('offset').value=p.offsetMinutes??'';$('mood').value=p.mood??'';$('note').value=p.note;}
 function input(){return {date:$('date').value,time:$('time').value,offsetMinutes:$('offset').value===''?null:Number($('offset').value),mood:$('mood').value===''?null:Number($('mood').value),note:$('note').value};}
 function clearDraft(){clearTimeout(timer);timer=null;draft=null;$('editor').hidden=true;fields({date:'',time:'',offsetMinutes:null,mood:null,note:''});$('confirm').checked=false;$('draft-state').textContent='';}
 function clearProfile(){symptoms.clear();weighted.clear();clearDraft();model=null;repoRev=null;$('profile-work').hidden=true;for(const k of ['drafts','observations'])$(k).replaceChildren();$('history').replaceChildren();$('summary-date').value='';$('summary-mood').value='';$('summary-note').value='';$('summary-confirm').checked=false;$('summary-state').textContent='';$('count').textContent='';}
 function lock(){epoch++;session?.lock();session=null;clearProfile();$('profile').replaceChildren();$('work').hidden=true;$('pass').value='';$('fiction').checked=false;status('Tagesdokumentation gesperrt.');}
 const run=fn=>async()=>{if(busy)return;busy=true;const g=epoch,controls=[...document.querySelectorAll('#daily input,#daily select,#daily textarea,#daily button')].filter(e=>e.id!=='dy-lock'&&!e.hasAttribute('data-help')),old=controls.map(e=>e.disabled);controls.forEach(e=>e.disabled=true);try{await fn(g);}catch(e){if(g===epoch)status(e.message+' – letzter gesicherter Stand bleibt erhalten.','error');}finally{busy=false;controls.forEach((e,i)=>e.disabled=old[i]);}};
 const weighted=initWeighted({run,session:()=>session,subject:id,revision:()=>repoRev,refresh,check,status});
 const symptoms=initSymptoms({run,session:()=>session,subject:id,revision:()=>repoRev,refresh,check});
 async function refresh(g){
  const sid=id(),rev=await session.revision(),m=await listDaily(session,sid),sy=await readSymptoms(session,sid),w=await readWeighted(session,sid);check(g);if(await session.revision()!==rev)throw Error('Bestand geändert; Profil erneut öffnen');check(g);model=m;repoRev=rev;
  const d=$('drafts').value,o=$('observations').value;
  $('drafts').replaceChildren(opt('Entwurf wählen',''),...m.drafts.map(r=>opt(describe(r)+(r.payload.target?' · Korrektur':' · Entwurf'),r.id)));$('drafts').value=d;
  $('observations').replaceChildren(opt('Bestätigte Beobachtung wählen',''),...m.observations.map(r=>opt(describe(r)+' · Rev. '+r.revision,r.id)));$('observations').value=o;
  $('count').textContent=m.observations.length+' bestätigte Einzelbeobachtungen · '+m.drafts.length+' offene Entwürfe';
  $('profile-work').hidden=false;renderSummary(false);symptoms.render(sy);weighted.render(w,sy);
 }
 function openDraft(d){draft=d;fields(d.payload.input);$('editor').hidden=false;$('confirm').checked=false;$('draft-state').textContent=(d.payload.target?'Korrekturentwurf':'Neuer Entwurf')+' · Revision '+d.revision+' · lokal gesichert';$('drafts').value=d.id;}
 async function save(g){if(!draft)return;clearTimeout(timer);timer=null;const next=await saveDailyDraft(session,id(),draft,input(),repoRev);check(g);draft=next;await refresh(g);$('drafts').value=draft.id;$('draft-state').textContent='Entwurf lokal verschlüsselt gespeichert · Revision '+draft.revision;}
 function renderSummary(load){
  const day=$('summary-date').value,old=model?.summaries.find(x=>x.payload.input.date===day);
  if(load){$('summary-mood').value=old?.payload.input.mood??'';$('summary-note').value=old?.payload.input.note??'';$('summary-confirm').checked=false;}
  $('summary-state').textContent=old?'Bestätigter Tageswert: '+label(old.payload.input.mood)+' · Revision '+old.revision+(summaryCurrent(old,model.observations)?' · Quellen aktuell':' · Einzelbewertungen geändert – erneut prüfen'):'Kein bestätigter Tageswert';
 }
 $('unlock').onclick=run(async g=>{if(!$('fiction').checked)throw Error('Fiktive Daten ausdrücklich bestätigen');const pass=$('pass').value;$('pass').value='';const s=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(g!==epoch||document.hidden){s.lock();return;}session?.lock();session=s;const profiles=await s.profiles();check(g);$('profile').replaceChildren(opt('Profil wählen',''),...profiles.map(p=>opt(p.payload.label+' · '+p.id.slice(0,8),p.id)));$('work').hidden=false;status('Tresor geöffnet; Profil wählen.');});
 $('profile').onchange=run(async g=>{clearProfile();if(id()){await refresh(g);$('summary-date').value=localInput().date;renderSummary(true);weighted.dateChanged();}});
 $('profile-new').onclick=run(async g=>{clearProfile();const p=await session.commit({type:'createProfile',label:'Tagesdokumentation-Testprofil'},await session.revision());check(g);$('profile').add(opt(p.payload.label+' · '+p.id.slice(0,8),p.id));$('profile').value=p.id;await refresh(g);$('summary-date').value=localInput().date;renderSummary(true);weighted.dateChanged();});
 $('new').onclick=run(async g=>{await save(g);const d=await createDailyDraft(session,id(),repoRev);check(g);await refresh(g);openDraft(d);});
 $('load').onclick=run(async g=>{const chosen=$('drafts').value;await save(g);const d=model.drafts.find(x=>x.id===chosen);if(!d)throw Error('Entwurf wählen');openDraft(d);});
 $('edit').onclick=run(async g=>{const chosen=$('observations').value;await save(g);const t=model.observations.find(x=>x.id===chosen);if(!t)throw Error('Beobachtung wählen');const d=await createDailyDraft(session,id(),repoRev,{id:t.id,revision:t.revision});check(g);await refresh(g);openDraft(d);});
 for(const k of ['date','time','offset','mood','note'])$(k).addEventListener('input',()=>{if(!draft)return;$('confirm').checked=false;$('draft-state').textContent='Entwurf noch nicht gesichert …';clearTimeout(timer);const delayed=()=>{if(!session||!draft)return;if(busy){timer=setTimeout(delayed,250);return;}run(save)();};timer=setTimeout(delayed,600);});
 $('save').onclick=run(save);
 $('discard').onclick=run(async g=>{if(!draft)throw Error('Entwurf wählen');clearTimeout(timer);await discardDailyDraft(session,id(),draft,repoRev);check(g);clearDraft();await refresh(g);status('Entwurf verworfen; bestätigte Beobachtungen unverändert.');});
 $('commit').onclick=run(async g=>{if(!$('confirm').checked)throw Error('Beobachtung ausdrücklich bestätigen');await save(g);await confirmDailyDraft(session,id(),draft,repoRev,'BESTÄTIGEN');check(g);clearDraft();await refresh(g);status('Einzelbeobachtung bestätigt.','success');});
 $('details').onclick=run(async g=>{const t=model.observations.find(x=>x.id===$('observations').value);if(!t)throw Error('Beobachtung wählen');const h=await session.entityHistory(id(),'synthetic',t.id);check(g);$('history').replaceChildren(...h.map(r=>{const p=document.createElement('p');p.textContent='Revision '+r.revision+' · '+describe(r)+' · UTC '+observedAt(r.payload.input)+' · erfasst '+r.recordedAt+' · Notiz: '+(r.payload.input.note||'—');return p;}));});
 $('summary-date').onchange=()=>{renderSummary(true);weighted.dateChanged();};
 for(const k of ['summary-mood','summary-note'])$(k).oninput=()=>$('summary-confirm').checked=false;
 $('summary-save').onclick=run(async g=>{if(!$('summary-confirm').checked)throw Error('Tageswert ausdrücklich bestätigen');await save(g);const date=$('summary-date').value,old=model.summaries.find(x=>x.payload.input.date===date);await confirmDaySummary(session,id(),date,$('summary-mood').value===''?null:Number($('summary-mood').value),$('summary-note').value,repoRev,old,'TAGESWERT BESTÄTIGEN');check(g);await refresh(g);renderSummary(true);status('Separater Tageswert bestätigt.','success');});
 $('summary-history').onclick=run(async g=>{const t=model.summaries.find(x=>x.payload.input.date===$('summary-date').value);if(!t)throw Error('Kein Tageswert vorhanden');const h=await session.entityHistory(id(),'synthetic',t.id);check(g);$('history').replaceChildren(...h.map(r=>{const p=document.createElement('p');p.textContent='Tageswert Revision '+r.revision+' · '+r.payload.input.date+' · '+label(r.payload.input.mood)+' · bestätigt '+r.recordedAt+' · '+r.sourceRefs.length+' Einzelrevisionen · '+(r.payload.input.note||'—');return p;}));});
 $('lock').onclick=lock;addEventListener('hashchange',()=>{if(location.hash!=='#daily')lock();});document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});
 for(const e of ['input','pointerdown','keydown'])document.addEventListener(e,()=>lastActivity=Date.now(),{passive:true});setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
}
