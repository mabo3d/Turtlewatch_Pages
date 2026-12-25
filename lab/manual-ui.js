import {setStatus} from '../ui/components.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {catalogFor,manualContext,saveDefinition,saveManualDraft,commitManualDraft} from './manual.js';
import {catalogMatches,BASE_CATALOG} from './catalog.js';
const $=id=>document.getElementById('ml-'+id);
const fields=['rawLabel','analyteId','parameterConfirmed','rawValue','valueMode','decimal','rawUnit','unitConfirmed','rawDate','datePrecision','rawReportDate','labName','sampleCode','sampleType','method','sampleId','sourceDocumentId','rawReference','lower','upper','lowerInclusive','upperInclusive','referenceApplicable','rawFlag','labFlag','correctionId','correctionReason'];
const defaults={valueMode:'auto',decimal:'auto',datePrecision:'exact-day',labFlag:'UNKNOWN'};
const option=(label,value)=>new Option(label,value);
export function initManualLab(){
 let session=null,context=null,catalog=[],draft=null,timer=null,epoch=0,busy=false,dirty=false,activeSubject='',lastActivity=Date.now();
 function hidePreview(){$('preview').hidden=true;$('confirm').checked=$('separate').checked=false;}
 function lock(){
   epoch++;clearTimeout(timer);session?.lock();session=null;context=null;catalog=[];draft=null;dirty=false;activeSubject='';
   $('work').hidden=true;$('pass').value='';$('fiction').checked=false;setStatus($('status'),'Repository gesperrt.');
   $('profile').replaceChildren();$('drafts').replaceChildren();$('observations').replaceChildren();$('custom-select').replaceChildren();$('custom-name').value=$('custom-alias').value='';
   for(const k of fields){const x=$(k);if(x.type==='checkbox')x.checked=false;else if(x.tagName==='SELECT'&&['analyteId','sampleId','sourceDocumentId','correctionId'].includes(k))x.replaceChildren();else x.value='';}
   $('preview-value').textContent=$('alias').textContent=$('draft-state').textContent='';$('issues').replaceChildren();hidePreview();
 }
 const subject=()=>{const id=$('profile').value;if(!session||!$('fiction').checked||!id)throw Error('Fiktives Profil und Umgebung bestätigen');return id;};
 function values(){const result={};for(const k of fields){const x=$(k);result[k]=x.type==='checkbox'?x.checked:x.value;}for(const key of ['referenceApplicable','lowerInclusive','upperInclusive'])result[key]=result[key]===''?null:result[key]==='true';return result;}
 function fill(v={}){
   for(const k of fields){const x=$(k),value=v[k]??defaults[k]??'';if(x.type==='checkbox')x.checked=!!value;else x.value=String(value);}
   hidePreview();dirty=false;
 }
 function reset(){clearTimeout(timer);draft=null;fill();$('draft-state').textContent='Neuer Entwurf';hint();}
 function hint(){const matches=catalogMatches($('rawLabel').value,catalog.filter(d=>d.analyteId.startsWith('CUSTOM:')));$('alias').textContent=matches.length?'Zuordnungsvorschlag: '+matches.map(x=>x.displayName+' ('+x.analyteId+')').join(' / '):'Keine eindeutige Katalogzuordnung. Unbekannten Parameter speichern oder eigene Definition anlegen.';}
 function check(g){if(g!==epoch||!session)throw Error('Sitzung beendet');}
 async function refresh(g,{preserve=true}={}){
   const sid=subject(),before=values();activeSubject=sid;const [next,defs]=await Promise.all([manualContext(session,sid),catalogFor(session,sid)]);check(g);context=next;catalog=defs;
   const set=(key,choices,empty)=>{$(key).replaceChildren(option(empty,''),...choices.map(x=>option(x.label,x.id)));};
   set('analyteId',[{id:'UNKNOWN',label:'Unbekannter Originalparameter'},...defs.map(d=>({id:d.analyteId,label:d.categories[0]+' · '+d.displayName}))],'Parameter ausdrücklich auswählen');
   set('sampleId',next.samples.map(r=>({id:r.id,label:(r.payload.collectedAt??'Datum unbekannt')+' · '+(r.payload.sampleCode??'Probe')+' · '+r.id.slice(0,8)})),'Neue separate Probe');
   set('sourceDocumentId',next.documents.map(r=>({id:r.id,label:r.payload.name+' · '+r.id.slice(0,8)})),'Manuelle Nutzerangabe (ohne Dokument)');
   set('correctionId',next.observations.map(r=>({id:r.id,label:r.rawLabel+' · '+r.rawValue+' · '+(r.collectedAt??'Datum unbekannt')+' · '+r.id.slice(0,8)})),'Keine Korrektur');
   set('drafts',next.drafts.map(r=>({id:r.id,label:(r.payload.rawInput.rawLabel||'Ohne Parameter')+' · Revision '+r.revision+' · '+r.id.slice(0,8)})),'Entwurf auswählen');
   set('custom-select',next.definitions.map(r=>({id:r.id,label:r.payload.definition.displayName+' · v'+r.revision})),'Neue Definition');
   $('catalog-info').textContent=BASE_CATALOG.length+' Basisparameter · '+next.definitions.length+' lokale Definitionen · keine geprüften Konversionsregeln';
   const cards=next.observations.map(o=>{const el=document.createElement('article');el.className='card';const h=document.createElement('h3'),p=document.createElement('p'),q=document.createElement('p');h.textContent=o.rawLabel+' · '+o.rawValue+' '+o.rawUnit;p.textContent=(o.collectedAt??'Entnahme unbekannt')+' · Revision '+o.revision+' · Originalreferenz: '+(o.reference.textOriginal??'unbekannt')+' · Laborflag: '+o.labFlag+' · Referenzvergleich: '+o.referenceStatus;q.textContent=o.qualityIssues.map(i=>i.code).join(' · ')+' · Nur Testbestand';el.append(h,p,q);return el;});
   $('observations').replaceChildren(...cards);if(!cards.length)$('observations').textContent='Noch keine bestätigte Beobachtung.';
   if(preserve)fill(before);hint();
 }
 function renderDraft(r){draft=r;dirty=false;$('draft-state').textContent='Verschlüsselt gespeichert · Revision '+r.revision;const d=r.payload,o=d.observation;$('preview-value').textContent=(o.analyteId??'Nicht zugeordnet')+' · '+o.rawValue+' '+o.rawUnit+' · '+(o.collectedAt??'Entnahme unbekannt')+' · Referenzvergleich: '+o.referenceStatus;
   $('issues').replaceChildren(...d.issues.map(i=>{const li=document.createElement('li');li.textContent=i.code+' · '+i.fields.join(', ')+(i.blockingScope==='commit'?' – Bestätigung blockiert':'');return li;}));$('preview').hidden=false;$('confirm').checked=$('separate').checked=false;$('commit').disabled=d.issues.some(i=>i.blockingScope==='commit');
 }
 function run(fn){return async()=>{if(busy)return;busy=true;const g=epoch;let success=false;const controls=[$('profile'),...fields.map(k=>$(k))];for(const x of controls)x.disabled=true;try{await fn(g);success=true;}catch(e){if(g===epoch)setStatus($('status'),e.message,'error');}finally{busy=false;for(const x of controls)x.disabled=false;if(success&&dirty&&session)schedule();}};}
 async function save(g){clearTimeout(timer);const sid=subject(),input=values(),version=await session.revision();check(g);const previous=draft;const result=await saveManualDraft(session,sid,input,version,previous?.id??null,previous?.revision??null);check(g);const changed=JSON.stringify(values())!==JSON.stringify(input);draft=result;const sel=$('drafts');let opt=[...sel.options].find(x=>x.value===result.id);if(!opt){opt=option('',result.id);sel.add(opt);}opt.textContent=(result.payload.rawInput.rawLabel||'Ohne Parameter')+' · Revision '+result.revision+' · '+result.id.slice(0,8);sel.value=result.id;if(changed){dirty=true;hidePreview();$('draft-state').textContent='Änderung noch nicht gespeichert';}else renderDraft(result);}
 const saveAction=run(save);
 function schedule(){clearTimeout(timer);timer=setTimeout(()=>{if(!busy&&dirty&&session)saveAction();},800);}
 function changed(){dirty=true;hidePreview();$('draft-state').textContent='Änderung wird als Entwurf gespeichert …';hint();schedule();}
 $('unlock').onclick=run(async g=>{if(!$('fiction').checked)throw Error('Fiktive Daten bestätigen');const pass=$('pass').value;$('pass').value='';const next=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(g!==epoch){next.lock();return;}session?.lock();session=next;const profiles=await session.profiles();check(g);$('profile').replaceChildren(option('Profil wählen',''),...profiles.map(p=>option(p.payload.label+' · '+p.id.slice(0,8),p.id)));$('work').hidden=false;setStatus($('status'),'Repository geöffnet');reset();});
 $('lock').onclick=lock;document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});addEventListener('hashchange',()=>{if(location.hash!=='#manual-lab')lock();});
 for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>lastActivity=Date.now(),{passive:true});
 setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
 $('profile-new').onclick=run(async g=>{if(!session||!$('fiction').checked)throw Error('Testumgebung bestätigen');if(dirty)throw Error('Offenen Entwurf zuerst speichern');const p=await session.commit({type:'createProfile',label:'Labor-Testprofil'},await session.revision());check(g);$('profile').add(option(p.payload.label+' · '+p.id.slice(0,8),p.id));$('profile').value=p.id;reset();await refresh(g);});
 $('profile').onchange=run(async g=>{if(dirty&&!confirm('Noch nicht gespeicherte Änderungen verwerfen?')){$('profile').value=activeSubject;return;}reset();if($('profile').value)await refresh(g);else {activeSubject='';context=null;catalog=[];$('observations').replaceChildren();$('drafts').replaceChildren();}});
 $('new').onclick=()=>{if(!busy){if(dirty&&!confirm('Noch nicht gespeicherte Änderungen verwerfen?'))return;reset();}};
 $('load').onclick=run(async g=>{if(dirty)throw Error('Offenen Entwurf zuerst speichern');const id=$('drafts').value;await refresh(g);const r=context.drafts.find(x=>x.id===id);if(!r)throw Error('Entwurf fehlt');fill(r.payload.rawInput);renderDraft(r);});
 $('custom-select').onchange=()=>{const r=context?.definitions.find(r=>r.id===$('custom-select').value);$('custom-name').value=r?.payload.definition.displayName??'';$('custom-alias').value=r?.payload.definition.aliases.join('; ')??'';};
 $('custom-save').onclick=run(async g=>{const sid=subject();if(dirty)throw Error('Offenen Entwurf zuerst speichern');await saveDefinition(session,sid,{displayName:$('custom-name').value,aliases:$('custom-alias').value.split(';').map(x=>x.trim()).filter(Boolean)},await session.revision(),$('custom-select').value||null);check(g);await refresh(g);setStatus($('status'),'Lokale Definition gespeichert; historische Werte unverändert.');});
 for(const k of fields)$(k).addEventListener('input',changed);
 $('sampleId').addEventListener('change',()=>{const r=context?.samples.find(r=>r.id===$('sampleId').value);if(r){$('rawDate').value=r.payload.rawDate;$('datePrecision').value=r.payload.datePrecision;}changed();});
 $('correctionId').addEventListener('change',()=>{const o=context?.observations.find(r=>r.id===$('correctionId').value);if(o){$('sampleId').value=o.sampleId;$('rawDate').value=o.rawDate;$('datePrecision').value=o.datePrecision;$('rawLabel').value=o.rawLabel;$('analyteId').value=o.analyteId.startsWith('UNKNOWN:')?'UNKNOWN':o.analyteId;$('parameterConfirmed').checked=false;}changed();});
 $('save').onclick=saveAction;
 $('commit').onclick=run(async g=>{if(!draft||dirty||!$('confirm').checked)throw Error('Aktuellen Entwurf prüfen und bestätigen');const sid=subject();const r=await commitManualDraft(session,sid,draft.id,draft.revision,await session.revision(),{confirmation:'BESTÄTIGEN',separateSample:$('separate').checked});check(g);reset();await refresh(g);setStatus($('status'),'Bestätigte synthetische Messung gespeichert · Revision '+r.revision,'success');});
}
