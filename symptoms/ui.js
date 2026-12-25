import {STARTER_LABELS,CHANGE_LABELS,INTENSITY_LABELS,FACTOR_LABELS,ref,episodeEnd,episodeObservations} from './contracts.js';
import {readSymptoms,saveCatalog,saveEpisode,saveObservation,withdrawObservation,daySymptoms,savePriority,weightedInput} from './store.js';
import {localInput} from '../daily/contracts.js';
const $=k=>document.getElementById('sy-'+k);
const opt=(label,value)=>new Option(label,value);
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
const time=t=>t.date+' '+t.time;
const label=o=>o.payload.label+' · '+time(o.payload.at);
const change=c=>CHANGE_LABELS[c]??'Nicht dokumentiert';
const intensity=c=>INTENSITY_LABELS[c]??'Nicht erhoben';
const factor=f=>f===null?'Nicht erhoben':FACTOR_LABELS[f-1];
export function initSymptoms({run,session,subject,revision,refresh,check}){
 let model=null,order=[],rankDay='',rankSource='',catalogEdit=null,episodeEdit=null,observationEdit=null;
 function resetFields(){catalogEdit=episodeEdit=observationEdit=null;for(const k of ['name','category','description','search','ep-label','ep-description','ep-body','ep-trigger','obs-label','obs-body','obs-trigger','obs-note'])$(k).value='';for(const k of ['favorite','ep-confirm','obs-confirm','rank-confirm'])$(k).checked=false;for(const k of ['obs-change','obs-intensity','obs-factor','ep-previous','obs-episode','starter'])$(k).value='';$('history').replaceChildren();$('editor-state').textContent='';}
 function clear(){if($('detail-dialog').open)$('detail-dialog').close();$('detail-content').replaceChildren();model=null;order=[];resetFields();rankDay='';rankSource='';$('day').value='';for(const pre of ['ep','obs'])for(const k of ['date','time','offset'])$(pre+'-'+k).value='';for(const k of ['catalog','quick','episodes','observations','obs-episode','ep-previous','rank'])$(k).replaceChildren();for(const k of ['day-list','rank-state','quality'])$(k).replaceChildren();}
 function currentTime(){const p=localInput();return {date:p.date,time:p.time,offsetMinutes:p.offsetMinutes};}
 function setTime(prefix,p){$(prefix+'-date').value=p.date;$(prefix+'-time').value=p.time;$(prefix+'-offset').value=p.offsetMinutes;}
 function getTime(prefix){return {date:$(prefix+'-date').value,time:$(prefix+'-time').value,offsetMinutes:$(prefix+'-offset').value===''?null:Number($(prefix+'-offset').value)};}
 function options(k,items,base){const selected=$(k).value;$(k).replaceChildren(opt(base,''),...items);if([...$(k).options].some(o=>o.value===selected))$(k).value=selected;}
 function renderCatalog(){const q=$('search').value.trim().toLocaleLowerCase('de');options('catalog',model.catalog.filter(x=>x.payload.name.toLocaleLowerCase('de').includes(q)).map(x=>opt(x.payload.name,x.id)),'Katalogeintrag wählen');options('quick',model.catalog.filter(x=>x.payload.favorite).map(x=>opt(x.payload.name,x.id)),'Favoriten wählen');}
 function renderRank(d){const selected=$('rank').value;$('rank').replaceChildren(...order.map((id,i)=>opt((i+1)+'. '+label(d.observations.find(x=>x.id===id)),id)));if(order.includes(selected))$('rank').value=selected;
  const exact=d.fresh&&JSON.stringify(order)===JSON.stringify(d.order.map(x=>x.id));$('rank-state').textContent=exact?'Tagesrangfolge gespeichert · Revision '+d.stored.revision:'Rangfolge noch nicht bestätigt / Quellen geändert';
  $('quality').textContent=exact&&weightedInput(model,$('day').value).ready?'Subjektive Eingaben für TW-DAILY-WEIGHTED v1.0 vollständig; Berechnung im gewichteten Tageswert möglich.':'Subjektive Eingaben noch nicht vollständig bestätigt. Kein berechneter Tageswert.';
 }
 function renderDay(reset=true){if(!model)return;const d=daySymptoms(model,$('day').value);const fingerprint=JSON.stringify(d.observations.map(ref));if(reset||rankDay!==$('day').value||rankSource!==fingerprint){order=d.order.map(x=>x.id);$('rank-confirm').checked=false;rankDay=$('day').value;rankSource=fingerprint;}
  $('day-list').replaceChildren();
  for(const ep of d.episodes){const e=ep.record,details=node('details',''),summary=node('summary',e.payload.label);details.append(summary,node('p','Beginn: '+time(e.payload.start)+' · '+(ep.end&&ep.end.payload.at.date===$('day').value?'An diesem Tag abgeschlossen':'Aktiv')));details.append(node('p',ep.today.length?ep.today.map(o=>time(o.payload.at)+' · '+change(o.payload.change)+' · Intensität: '+intensity(o.payload.intensity)+' · Wohlfühl-Faktor: '+factor(o.payload.factor)).join('\n'):'Nicht dokumentiert – Episode bleibt aktiv.'));details.append(node('p',e.payload.description||'Keine Beschreibung'),node('p','Körperstelle: '+(e.payload.body||'—')+' · mögliche Auslöser: '+(e.payload.trigger||'—')));$('day-list').append(details);}
  for(const o of d.observations.filter(x=>!x.payload.episodeId)){const details=node('details','');details.append(node('summary',o.payload.label),node('p',time(o.payload.at)+' · '+change(o.payload.change)+' · Intensität: '+intensity(o.payload.intensity)+' · Wohlfühl-Faktor: '+factor(o.payload.factor)),node('p',o.payload.note||'Keine Notiz'));$('day-list').append(details);}
  if(!$('day-list').childElementCount)$('day-list').append(node('p','Keine bestätigten Beobachtungen oder aktiven Episoden an diesem Tag.'));
  renderRank(d);
 }
 function render(m){model=m;if(!$('day').value)$('day').value=localInput().date;if(!$('ep-date').value)setTime('ep',currentTime());if(!$('obs-date').value)setTime('obs',currentTime());
  renderCatalog();options('episodes',m.episodes.map(e=>opt(e.payload.label+' · '+time(e.payload.start)+(episodeEnd(m.observations,e.id)?' · abgeschlossen':' · aktiv'),e.id)),'Episode wählen');
  options('obs-episode',m.episodes.map(e=>opt(e.payload.label+' · '+time(e.payload.start)+(episodeEnd(m.observations,e.id)?' · abgeschlossen':' · aktiv'),e.id)),'Einmalige Beobachtung');
  options('ep-previous',m.episodes.filter(e=>episodeEnd(m.observations,e.id)).map(e=>opt(e.payload.label+' · '+time(e.payload.start),e.id)),'Keine frühere Episode');
  options('observations',m.observations.map(o=>opt(label(o)+(o.payload.status==='withdrawn'?' · entfernt':''),o.id)),'Beobachtung wählen');renderDay(false);
 }
 function selectedCatalog(){const id=$('catalog').value;const c=model.catalog.find(x=>x.id===id);if(!c)throw Error('Katalogeintrag wählen');return c;}
 function chooseCat(id){$('search').value='';renderCatalog();$('catalog').value=id;$('quick').value=id;$('ep-confirm').checked=false;$('obs-confirm').checked=false;}
 function after(g){check(g);return refresh(g);}
 const confirm=k=>{if(!$(k).checked)throw Error('Ausdrückliche Bestätigung erforderlich');return 'BESTÄTIGEN';};
 $('starter').replaceChildren(opt('Vorlage wählen',''),...STARTER_LABELS.map(n=>opt(n,n)));
 $('starter').onchange=()=>{if($('starter').value)$('name').value=$('starter').value;};
 $('search').oninput=()=>{if(model)renderCatalog();};
 $('catalog').onchange=()=>{$('ep-confirm').checked=false;$('obs-confirm').checked=false;};
 $('quick').onchange=()=>{if($('quick').value)chooseCat($('quick').value);};
 $('catalog-new').onclick=()=>{catalogEdit=null;for(const k of ['name','category','description'])$(k).value='';$('favorite').checked=false;$('editor-state').textContent='Neuer Katalogeintrag';};
 $('catalog-edit').onclick=run(async()=>{const c=selectedCatalog();catalogEdit=c;$('name').value=c.payload.name;$('category').value=c.payload.category;$('description').value=c.payload.description;$('favorite').checked=c.payload.favorite;$('editor-state').textContent='Katalogrevision '+c.revision;});
 $('catalog-save').onclick=run(async g=>{const c=await saveCatalog(session(),subject(),{name:$('name').value,category:$('category').value,description:$('description').value,favorite:$('favorite').checked},revision(),catalogEdit);check(g);catalogEdit=c;await after(g);chooseCat(c.id);$('editor-state').textContent='Katalogeintrag lokal gesichert · Revision '+c.revision;});
 $('ep-new').onclick=()=>{episodeEdit=null;for(const k of ['ep-label','ep-body','ep-trigger','ep-description','ep-previous'])$(k).value='';setTime('ep',currentTime());$('ep-confirm').checked=false;$('editor-state').textContent='Neue unabhängige Episode';};
 $('ep-edit').onclick=run(async()=>{const e=model.episodes.find(x=>x.id===$('episodes').value);if(!e)throw Error('Episode wählen');episodeEdit=e;chooseCat(e.payload.catalogId);for(const k of ['label','body','trigger','description'])$('ep-'+k).value=e.payload[k];$('ep-previous').value=e.payload.previousId??'';setTime('ep',e.payload.start);$('ep-confirm').checked=false;$('editor-state').textContent='Episode korrigieren · Revision '+e.revision;});
 $('ep-save').onclick=run(async g=>{const e=await saveEpisode(session(),subject(),{catalogId:selectedCatalog().id,label:$('ep-label').value,body:$('ep-body').value,trigger:$('ep-trigger').value,description:$('ep-description').value,start:getTime('ep'),previousId:$('ep-previous').value||null},revision(),episodeEdit,confirm('ep-confirm'));check(g);episodeEdit=e;await after(g);$('episodes').value=e.id;$('obs-episode').value=e.id;$('ep-confirm').checked=false;$('editor-state').textContent='Episode lokal gesichert · Revision '+e.revision;});
 $('obs-episode').onchange=()=>{const e=model?.episodes.find(x=>x.id===$('obs-episode').value);if(e){chooseCat(e.payload.catalogId);$('obs-label').value=e.payload.label;$('obs-body').value=e.payload.body;$('obs-trigger').value=e.payload.trigger;}$('obs-confirm').checked=false;};
 $('obs-new').onclick=()=>{observationEdit=null;for(const k of ['obs-label','obs-body','obs-trigger','obs-note','obs-episode','obs-change','obs-intensity','obs-factor'])$(k).value='';setTime('obs',{...currentTime(),date:$('day').value||localInput().date});$('obs-confirm').checked=false;$('editor-state').textContent='Neue Beobachtung';};
 $('obs-edit').onclick=run(async()=>{const o=model.observations.find(x=>x.id===$('observations').value);if(!o)throw Error('Beobachtung wählen');observationEdit=o;chooseCat(o.payload.catalogId);$('obs-episode').value=o.payload.episodeId??'';for(const k of ['label','body','trigger','note','change','intensity','factor'])$('obs-'+k).value=o.payload[k]??'';setTime('obs',o.payload.at);$('obs-confirm').checked=false;$('editor-state').textContent='Beobachtung korrigieren · Revision '+o.revision;});
 $('obs-save').onclick=run(async g=>{const o=await saveObservation(session(),subject(),{catalogId:selectedCatalog().id,episodeId:$('obs-episode').value||null,label:$('obs-label').value,body:$('obs-body').value,trigger:$('obs-trigger').value,note:$('obs-note').value,at:getTime('obs'),change:$('obs-change').value||null,intensity:$('obs-intensity').value||null,factor:$('obs-factor').value===''?null:Number($('obs-factor').value)},revision(),observationEdit,confirm('obs-confirm'));check(g);observationEdit=o;$('day').value=o.payload.at.date;await after(g);$('observations').value=o.id;$('obs-confirm').checked=false;$('editor-state').textContent='Beobachtung bestätigt · Revision '+o.revision;});
 $('obs-remove').onclick=run(async g=>{const o=model.observations.find(x=>x.id===$('observations').value);if(!o)throw Error('Beobachtung wählen');await withdrawObservation(session(),subject(),o,revision(),confirm('obs-confirm'));check(g);observationEdit=null;await after(g);$('obs-confirm').checked=false;$('editor-state').textContent='Beobachtung aus dem Tagesbestand entfernt; Historie bleibt.';});
 $('detail-open').onclick=run(async()=>{if(!$('history').childElementCount)throw Error('Zuerst eine Historie auswählen');$('detail-content').replaceChildren(...Array.from($('history').children,x=>x.cloneNode(true)));$('detail-dialog').showModal();});
 $('detail-close').onclick=()=>$('detail-dialog').close();
 $('detail-dialog').addEventListener('close',()=>{$('detail-content').replaceChildren();if(!$('detail-open').closest('[hidden]'))$('detail-open').focus();});
 async function history(g,r){if(!r)throw Error('Eintrag wählen');const h=await session().entityHistory(subject(),'synthetic',r.id);check(g);$('history').replaceChildren(...h.map(x=>node('p','Revision '+x.revision+' · '+x.recordedAt+'\n'+JSON.stringify(x.payload,null,2))));}
 $('catalog-history').onclick=run(g=>history(g,selectedCatalog()));
 $('ep-history').onclick=run(async g=>{const e=model.episodes.find(x=>x.id===$('episodes').value);await history(g,e);const all=episodeObservations(model.observations,e.id);$('history').append(...all.map(o=>node('p',label(o)+' · '+change(o.payload.change)+' · '+intensity(o.payload.intensity)+' · '+factor(o.payload.factor)+' · '+o.payload.note)));});
 $('obs-history').onclick=run(g=>history(g,model.observations.find(x=>x.id===$('observations').value)));
 $('day').onchange=()=>renderDay();
 for(const [k,n] of [['rank-up',-1],['rank-down',1]])$(k).onclick=()=>{const i=order.indexOf($('rank').value),j=i+n;if(i<0||j<0||j>=order.length)return;[order[i],order[j]]=[order[j],order[i]];$('rank-confirm').checked=false;renderRank(daySymptoms(model,$('day').value));};
 $('rank-save').onclick=run(async g=>{await savePriority(session(),subject(),$('day').value,order,revision(),daySymptoms(model,$('day').value).stored,confirm('rank-confirm'));check(g);await after(g);renderDay();$('editor-state').textContent='Tagesrangfolge bestätigt.';});
 $('rank-history').onclick=run(g=>history(g,daySymptoms(model,$('day').value).stored));
 for(const k of ['ep-label','ep-body','ep-trigger','ep-description','ep-previous','ep-date','ep-time','ep-offset'])$(k).oninput=()=>$('ep-confirm').checked=false;
 for(const k of ['obs-label','obs-body','obs-trigger','obs-note','obs-date','obs-time','obs-offset','obs-intensity','obs-change','obs-factor'])$(k).oninput=()=>$('obs-confirm').checked=false;
 return {render,clear};
}
