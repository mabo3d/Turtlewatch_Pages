import {readTreatment,treatmentForSample} from '../treatment/store.js';
import {readPreferences} from '../core/view-settings.js';
import {applyViewPreferences,clearViewPreferences} from '../ui/preferences-ui.js';
import {setStatus} from '../ui/components.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {archiveContext,archiveFile,filterObservations,observationDetail,attachEvidence} from './archive.js';
import {showOriginal} from './original-view.js';
const $=id=>document.getElementById('ar-'+id),node=(tag,text)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;return a;},opt=(label,value)=>new Option(label,value);
const labelDate=o=>o.collectedAt??'Entnahme unbekannt';
const fields=['rawLabel','analyteId','rawValue','valueMode','decimal','rawUnit','rawDate','datePrecision','rawReportDate','rawReference','lower','upper','lowerInclusive','upperInclusive','referenceApplicable','rawFlag','labFlag','method','sampleType','labName','sampleCode'];
const defaults={valueMode:'auto',decimal:'auto',datePrecision:'exact-day',labFlag:'UNKNOWN'};
export function initArchive(){
 let session=null,context=null,detail=null,revision=null,previewed=null,controller=null,deletion=null,busy=false,epoch=0,lastActivity=Date.now();
 const status=(t,state='neutral')=>setStatus($('status'),t,state);
 const check=g=>{if(g!==epoch||!session)throw Error('Sitzung beendet');};
 const subject=()=>{if(!session||!$('fiction').checked||!$('profile').value)throw Error('Fiktives Profil ausdrücklich wählen');return $('profile').value;};
 function clearOriginal(){controller?.abort();controller=null;previewed=null;$('original').replaceChildren();$('original-info').textContent='';$('page').value='1';$('page').max='1';$('verify').checked=false;}
 function clearDelete(){deletion?.cancel();deletion=null;$('delete-info').textContent='';$('delete-confirm').checked=false;$('delete-execute').disabled=true;}
 function clearDetail(){detail=null;$('detail').hidden=true;$('detail-title').textContent='';$('details').replaceChildren();$('history').replaceChildren();$('sources').replaceChildren();$('evidence-list').replaceChildren();$('treatment-context').replaceChildren();for(const k of fields)$(k).value=defaults[k]??'';$('location').value=$('reason').value='';$('verify').checked=false;}
 function lock(){epoch++;clearViewPreferences(document.getElementById('archive-lab'));clearOriginal();clearDelete();clearDetail();session?.lock();session=null;context=null;revision=null;$('pass').value='';$('fiction').checked=false;$('file').value='';$('profile').replaceChildren();$('docs').replaceChildren();$('parameter').replaceChildren();$('table').replaceChildren();$('count').textContent='';$('analyteId').replaceChildren();$('search').value=$('from').value=$('to').value='';$('work').hidden=true;status('Repository gesperrt.');}
 const run=fn=>async()=>{if(busy)return;busy=true;const g=epoch,controls=[...$('work').querySelectorAll('input,button,select'),$('unlock'),$('fiction')],states=controls.map(x=>x.disabled);for(const x of controls)x.disabled=true;try{await fn(g);}catch(e){if(g===epoch)status(e.message,'error');}finally{busy=false;controls.forEach((x,i)=>x.disabled=states[i]);if(g===epoch)$('delete-execute').disabled=!deletion;}};
 function renderTable(){
  const rows=filterObservations(context?.observations??[],{analyteId:$('parameter').value,search:$('search').value,from:$('from').value,to:$('to').value});
  $('count').textContent=rows.length+' bestätigte synthetische Messungen';
  $('table').replaceChildren(...rows.map(o=>{
   const tr=node('tr'),b=node('button','Details');b.type='button';b.dataset.helpRef='ar-row-details';b.onclick=run(async g=>{await openDetail(g,o.id);});
   for(const value of [labelDate(o),o.rawLabel,o.rawValue+' '+o.rawUnit,o.reference.textOriginal??'unbekannt',o.labFlag,o.referenceStatus,'r'+o.revision])tr.append(node('td',value));
   const td=node('td');td.append(b);tr.append(td);return tr;
  }));
 }
 async function refresh(g,{docId='',obsId=''}={}){
  const id=subject(),r=await session.revision(),c=await archiveContext(session,id),pref=await readPreferences(session,id);check(g);if(await session.revision()!==r)throw Error('Bestand geändert; erneut öffnen');check(g);revision=r;context=c;applyViewPreferences(document.getElementById('archive-lab'),pref.preferences);clearOriginal();clearDelete();
  $('docs').replaceChildren(opt('Original auswählen',''),...c.documents.map(d=>opt(d.payload.name+' · '+d.payload.byteLength+' B · '+d.id.slice(0,8),d.id)));$('docs').value=docId;
  $('parameter').replaceChildren(opt('Alle Parameter',''),...Array.from(new Map(c.observations.map(o=>[o.analyteId,o.rawLabel]))).map(([id,l])=>opt(l+' · '+id,id)));
  $('analyteId').replaceChildren(opt('Parameter ausdrücklich wählen',''),opt('Unbekannter Originalparameter','UNKNOWN'),...c.definitions.map(d=>opt(d.displayName,d.analyteId)));
  renderTable();clearDetail();if(obsId&&c.observations.some(o=>o.id===obsId))await openDetail(g,obsId);
 }
 function item(label,value){const d=node('div');d.append(node('strong',label),node('p',value??'unbekannt'));return d;}
 async function openDetail(g,id){
  const d=await observationDetail(session,subject(),id),sid=subject(),t=await readTreatment(session,sid),samples=await session.entities(sid,'synthetic','LabSample');check(g);if(await session.revision()!==revision)throw Error('Bestand geändert; erneut öffnen');check(g);clearDetail();detail=d;const o=d.current.payload;
  $('detail').hidden=false;const view=document.getElementById('archive-lab');for(const [id,key] of [['history-toggle','archiveHistory'],['sources-toggle','archiveSources'],['evidence-toggle','archiveEvidence']])$(id).open=view.dataset[key]!=='false';$('detail-title').textContent=o.rawLabel+' · '+o.rawValue+' '+o.rawUnit;
  $('details').append(item('Parameter / Katalogversion',o.analyteId+' · '+o.mappingVersion),item('Entnahme',labelDate(o)+' · '+o.datePrecision),item('Befunddatum',o.reportDate),item('Wertart / Komparator',o.valueStatus+' · '+(o.comparator??'—')),item('Referenz (Original)',o.reference.textOriginal),item('Referenzgrenzen',JSON.stringify(o.reference)),item('Laborflag / rechnerischer Status',o.labFlag+' · '+o.referenceStatus),item('Qualität / Eignung',o.qualityIssues.map(i=>i.code).join(' · ')+' · keine reale Analyse'),item('Messungs-ID / Probe',o.observationId+' · '+o.sampleId));
  const sample=samples.find(s=>s.id===o.sampleId),ctx=treatmentForSample(t,sample,sid),name=r=>t.products.find(p=>p.id===r.payload.productId)?.payload.name??'Präparat';
  $('treatment-context').append(node('p',ctx.quality==='unknown'?'Entnahmezeit unklar – keine zeitliche Zuordnung.':ctx.quality==='exact-time-same-calendar-day'?'Kalendertagesbezug mit UTC-Zeitvergleich; keine Wirkungsannahme.':'Nur Kalendertagesbezug; zeitliche Reihenfolge nicht gesichert.'));
  for(const {record,match,cycle} of ctx.plans)$('treatment-context').append(item('Geplant · '+name(record), (match==='certain'?'Zeitraum sicher':'Zeitraum möglich')+' · '+(cycle?'Zyklustag '+cycle.day+': '+(cycle.slots.map(s=>(s.time??'Zeit unbekannt')+' / '+(s.amount??'Menge unbekannt')+' '+s.unit).join(', ')||'keine geplante Einnahme'):record.payload.dosePerIntake===null?'Menge unbekannt':record.payload.dosePerIntake+' '+record.payload.unit)+' · Revision '+record.revision));
  for(const {record,relation} of ctx.relations??[])$('treatment-context').append(item('Berichtet · '+name(record),record.payload.at.date+' '+record.payload.at.time+' · '+({taken:'eingenommen',skipped:'nicht eingenommen',unknown:'unbekannt'})[record.payload.state]+' · '+(record.payload.amount??'Menge unbekannt')+' '+record.payload.unit+' · '+({before:'vor Entnahme',same:'zeitgleich',after:'nach Entnahme (keine Eingabe für vorherige Auswertung)','last-prior':'letzte berichtete Einnahme davor',unknown:'Reihenfolge unbekannt'})[relation]+' · Revision '+record.revision));
  if(ctx.issues.length)$('treatment-context').append(node('p','Technische Datenqualität: '+[...new Set(ctx.issues.map(i=>i.code))].join(' · ')));
  if(!ctx.plans.length&&!ctx.intakes.length)$('treatment-context').append(node('p','Keine zugeordneten Dokumentationseinträge; keine Aussage über tatsächliche Einnahmen.'));
  $('history').append(...d.history.map(r=>item('Revision '+r.revision+' · '+r.recordedAt,r.payload.rawValue+' '+r.payload.rawUnit+' · '+(r.payload.correctionReason??r.payload.provenance.type))));
  if(d.retention)$('history').prepend(item('Erhalt nach Quellenlöschung','Frühere Revisionen bis '+d.retention+' wurden aus dem aktiven Bestand entfernt; die Messungs-ID bleibt erhalten.'));
  const addDoc=(doc,label)=>{const p=node('p',label+' · '+doc.payload.name+' · '+doc.id.slice(0,8)+' '),b=node('button','Original auswählen');b.dataset.helpRef='ar-source-select';b.onclick=()=>{$('docs').value=doc.id;clearOriginal();clearDelete();status('Original ausgewählt; zum Prüfen öffnen.');};p.append(b);$('sources').append(p);};
  for(const doc of d.historicalDocuments)addDoc(doc,d.activeDocuments.some(x=>x.id===doc.id)?'Aktive Quelle':'Historische Quelle');
  for(const row of d.rows){const x=node('details');x.append(node('summary','Extrahierte Rohzeile · '+row.id.slice(0,8)),node('pre',JSON.stringify({source:row.payload.extracted.source,original:row.payload.original,review:row.payload.reviewInput},null,2)));$('sources').append(x);}
  for(const e of d.evidence){const p=e.record.payload,doc=context.documents.find(x=>x.id===p.documentId);$('evidence-list').append(item((e.compatible?'Gleichwertig':'Abweichend / frühere Revision')+' · '+(doc?.payload.name??'Quelle'),p.location+' · '+p.identityReason+' · geprüft '+e.record.recordedAt+' · Messungsrevision '+p.targetRevision));if(doc)addDoc(doc,'Zusätzlicher Beleg');}
  if(!d.evidence.length)$('evidence-list').append(node('p','Keine zusätzlichen geprüften Quellen.'));
 }
 $('unlock').onclick=run(async g=>{
  if(!$('fiction').checked)throw Error('Fiktive Daten bestätigen');const pass=$('pass').value;$('pass').value='';
  const next=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(g!==epoch){next.lock();return;}session?.lock();session=next;
  const profiles=await session.profiles();check(g);clearOriginal();clearDelete();clearDetail();context=null;revision=null;$('docs').replaceChildren();$('table').replaceChildren();$('count').textContent='';$('parameter').replaceChildren();$('profile').replaceChildren(opt('Profil wählen',''),...profiles.map(p=>opt(p.payload.label,p.id)));$('work').hidden=false;status('Repository geöffnet.');
 });
 $('lock').onclick=lock;document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});addEventListener('hashchange',()=>{if(location.hash!=='#archive-lab')lock();});for(const e of ['input','pointerdown','keydown'])document.addEventListener(e,()=>lastActivity=Date.now(),{passive:true});setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
 $('profile-new').onclick=run(async g=>{if(!session||!$('fiction').checked)throw Error('Testumgebung bestätigen');const p=await session.commit({type:'createProfile',label:'Archiv-Testprofil'},await session.revision());check(g);$('profile').add(opt(p.payload.label,p.id));$('profile').value=p.id;await refresh(g);});
 $('profile').onchange=run(async g=>{clearViewPreferences(document.getElementById('archive-lab'));clearOriginal();clearDelete();clearDetail();if($('profile').value)await refresh(g);else{clearViewPreferences(document.getElementById('archive-lab'));context=null;$('docs').replaceChildren();$('table').replaceChildren();$('count').textContent='';$('parameter').replaceChildren();}});
 $('upload').onclick=run(async g=>{const f=$('file').files[0],id=subject(),result=await archiveFile(session,id,f,revision);check(g);$('file').value='';await refresh(g,{docId:result.document.id,obsId:detail?.current.id});status(result.duplicate?'Identische Datei bereits im Archiv.':'Original verschlüsselt archiviert.');});
 $('docs').onchange=()=>{clearOriginal();clearDelete();};
 $('open').onclick=run(async g=>{
  const id=subject(),docId=$('docs').value,page=+$('page').value;clearOriginal();$('page').value=String(page);
  if(!docId||!Number.isInteger(page)||page<1)throw Error('Original und Seite wählen');
  controller=new AbortController();const data=await session.readDocument(id,docId);try{check(g);const view=await showOriginal(data.bytes,data.document,{page,signal:controller.signal});check(g);$('original').replaceChildren(view.node);$('page').max=String(view.pages);$('original-info').textContent=view.caption+' · Integrität geprüft (SHA-256)';previewed=docId;status('Original lokal geöffnet.');}finally{data.bytes.fill(0);}
 });
 for(const k of ['search','parameter','from','to'])$(k).addEventListener('input',renderTable);
 for(const k of [...fields,'location','reason'])$(k).addEventListener('input',()=>{$('verify').checked=false;});
 $('attach').onclick=run(async g=>{
  if(!detail||!$('verify').checked||!previewed||previewed!==$('docs').value)throw Error('Original öffnen und Quellenprüfung ausdrücklich bestätigen');
  const input={parameterConfirmed:true,unitConfirmed:true};for(const k of fields)input[k]=$(k).value;for(const k of ['lowerInclusive','upperInclusive','referenceApplicable'])input[k]=input[k]===''?null:input[k]==='true';
  const id=subject(),obsId=detail.current.id,docId=previewed;
  await attachEvidence(session,id,obsId,detail.current.revision,docId,input,{confirmation:'QUELLE BESTÄTIGEN',location:$('location').value,identityReason:$('reason').value,expectedRepositoryRevision:revision});check(g);await refresh(g,{docId,obsId});status('Zusätzlicher unabhängiger Quellenbeleg gespeichert. Keine neue Messung.');
 });
 $('delete-preview').onclick=run(async g=>{clearDelete();const docId=$('docs').value;if(!docId)throw Error('Original auswählen');const d=await session.previewDeletion({type:'entity',subjectId:subject(),id:docId,dataClass:'synthetic'});check(g);deletion=d;const s=d.summary;$('delete-info').textContent='Entfernte Revisionsketten: '+s.entities+' · Revisionen: '+s.revisions+' · Dokumentblöcke: '+s.chunks+' · durch unabhängigen Beleg erhaltene Messungen: '+s.preservedObservations+' · '+Object.entries(s.kinds).map(([k,n])=>k+': '+n).join(', ')+' · alte Quellenhistorie wird entfernt; externe Backups bleiben.';});
 $('delete-execute').onclick=run(async g=>{if(!deletion||!$('delete-confirm').checked)throw Error('Löschfolgen ausdrücklich bestätigen');const s=await deletion.execute('LÖSCHEN');check(g);await refresh(g,{obsId:detail?.current.id});status('Quelle kontrolliert gelöscht · erhaltene Messungen: '+s.preservedObservations);});
}
