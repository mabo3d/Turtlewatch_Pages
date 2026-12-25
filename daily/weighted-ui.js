import {snapshot,proposalCurrent,confirmationCurrent,saveWeightedProposal,confirmWeighted,validValue} from './weighted.js';
import {ref} from '../symptoms/contracts.js';
const $=k=>document.getElementById('wt-'+k),date=()=>document.getElementById('dy-summary-date').value;
const node=(tag,t)=>{const a=document.createElement(tag);a.textContent=t;return a;};
const opt=(l,v)=>new Option(l,v),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const messages={NO_OBSERVATIONS:'Keine bestätigten Symptombeobachtungen',RANK_MISSING_OR_STALE:'Rangfolge fehlt oder ist veraltet',NO_ELIGIBLE_OBSERVATIONS:'Keine geeigneten ausgewählten Beobachtungen',FACTOR_MISSING:'Wohlfühl-Faktor fehlt'};
const localized=v=>v?.replace('.',',')??'—';
export function initWeighted({run,session,subject,revision,refresh,check,status}){
 let m=null,sy=null,day='',exclusions=[],dirty=false;
 function reset(){day='';exclusions=[];dirty=false;m=null;sy=null;for(const k of ['candidate','excluded'])$(k).replaceChildren();for(const k of ['proposal','confirmed','rows','history'])$(k).replaceChildren();$('exclude-reason').value=$('reason').value=$('value').value='';$('mode').value='accepted';$('confirm').checked=false;}
 function chosen(){return m?.proposals.find(x=>x.payload.date===date());}
 function clearConfirmation(){ $('confirm').checked=false; }
 function render(force=false){
  if(!m||!sy)return;
  const d=date(),q=chosen(),same=day===d;if(!same||force){day=d;exclusions=q?structuredClone(q.payload.snapshot.exclusions):[];dirty=false;$('value').value=q?.payload.snapshot.result?.value??'';$('mode').value=q?.payload.snapshot.quality==='ready'?'accepted':'manual';$('reason').value='';$('exclude-reason').value='';$('history').replaceChildren();clearConfirmation();}
  const obs=sy.observations.filter(r=>r.payload.status==='confirmed'&&r.payload.at.date===d);
  const label=r=>r?r.payload.label+' · '+r.payload.at.time+' · Faktor '+(r.payload.factor??'unbekannt'):'Veraltete Quellenrevision';
  const old=$('candidate').value;$('candidate').replaceChildren(opt('Beobachtung wählen',''),...obs.filter(o=>!exclusions.some(e=>e.observation.id===o.id)).map(o=>opt(label(o),o.id)));$('candidate').value=old;
  const excludedOld=$('excluded').value;$('excluded').replaceChildren(opt('Ausschluss wählen',''),...exclusions.map(e=>opt(label(obs.find(o=>equal(ref(o),e.observation)))+' · '+e.reason,e.observation.id)));$('excluded').value=excludedOld;
  const fresh=q&&proposalCurrent(q,sy);$('proposal').replaceChildren();$('rows').replaceChildren();
  if(q){const p=q.payload.snapshot;const desc=p.quality==='ready'?'Berechneter, unbestätigter Vorschlag '+localized(p.result.value)+' · n='+p.result.n+' · '+p.result.numerator+'/'+p.result.denominator:'Berechnung blockiert: '+p.issues.map(x=>messages[x]??x).join(' · ');
   $('proposal').append(node('p',desc+' · TW-DAILY-WEIGHTED v1.0 · Revision '+q.revision+' · '+q.recordedAt+(fresh?'':' · VERALTET')));
   for(const e of p.entries)$('rows').append(node('p','Rang '+e.rank+' · '+label(obs.find(o=>equal(ref(o),e.observation)))+' · F='+ (e.factor??'unbekannt')+' · w='+e.weight));
   for(const e of p.exclusions)$('rows').append(node('p','Ausgeschlossen: '+label(obs.find(o=>equal(ref(o),e.observation)))+' · '+e.reason));
  }else $('proposal').append(node('p','Noch kein gespeicherter Berechnungsvorschlag.'));
  if(dirty)$('proposal').append(node('p','Auswahl geändert – Vorschlag erneut erzeugen.'));
  const c=m.confirmations.find(r=>r.payload.date===d);$('confirmed').textContent=c?'Bestätigter Tageswert: '+localized(c.payload.value)+' · '+({accepted:'Vorschlag angenommen',corrected:'Korrigiert',manual:'Manuell'}[c.payload.mode])+' · Revision '+c.revision+(confirmationCurrent(c,m,sy)?' · Quellen aktuell':' · Erneut prüfen'):'Kein nach D024 bestätigter Tageswert.';
 }
 function setMode(){const p=chosen()?.payload.snapshot;if($('mode').value==='accepted')$('value').value=p?.result?.value??'';clearConfirmation();}
 $('mode').onchange=setMode;for(const k of ['value','reason'])$(k).oninput=clearConfirmation;
 $('rank-day').onclick=()=>{const el=document.getElementById('sy-day');el.value=date();el.dispatchEvent(new Event('change'));el.scrollIntoView({block:'center'});el.focus();};
 $('exclude').onclick=run(async()=>{const r=sy?.observations.find(o=>o.id===$('candidate').value&&o.payload.status==='confirmed'&&o.payload.at.date===date()),reason=$('exclude-reason').value.trim();if(!r||!reason)throw Error('Beobachtung und Ausschlussgrund erforderlich');exclusions.push({observation:ref(r),reason});$('exclude-reason').value='';dirty=true;clearConfirmation();render();});
 $('include').onclick=run(async()=>{const id=$('excluded').value;if(!id)throw Error('Ausschluss wählen');exclusions=exclusions.filter(e=>e.observation.id!==id);dirty=true;clearConfirmation();render();});
 $('calculate').onclick=run(async g=>{if(!date())throw Error('Datum wählen');await saveWeightedProposal(session(),subject(),date(),exclusions,revision());check(g);await refresh(g);render(true);status('Berechnungsvorschlag lokal gespeichert; noch nicht bestätigt.','success');});
 $('save').onclick=run(async g=>{if(dirty||!$('confirm').checked)throw Error('Aktuellen Vorschlag ausdrücklich bestätigen');const q=chosen();if(!q||!proposalCurrent(q,sy))throw Error('Vorschlag fehlt oder ist veraltet');const mode=$('mode').value,raw=$('value').value.trim().replace(',','.'),value=/^[1-5]$/.test(raw)?raw+'.00':/^[1-5]\.\d$/.test(raw)?raw+'0':raw;if(!validValue(value))throw Error('Tageswert 1,00 bis 5,00 eingeben');
  await confirmWeighted(session(),subject(),ref(q),mode,value,$('reason').value.trim(),revision(),'TAGESWERT BESTÄTIGEN');check(g);await refresh(g);clearConfirmation();status('Gewichteter/manueller Tageswert ausdrücklich bestätigt.','success');});
 $('history-open').onclick=run(async g=>{const q=chosen(),c=m?.confirmations.find(r=>r.payload.date===date());if(!q&&!c)throw Error('Keine Historie vorhanden');const h=(await Promise.all([q,c].filter(Boolean).map(r=>session().entityHistory(subject(),'synthetic',r.id)))).flat();check(g);$('history').replaceChildren(...h.map(r=>node('p',r.kind+' · Revision '+r.revision+' · '+r.recordedAt+' · '+JSON.stringify(r.payload))));});
 return {clear:reset,render(data,symptoms){m=data;sy=symptoms;render();},dateChanged(){render(true);}};
}
