import {readPreferences} from '../core/view-settings.js';
import {applyViewPreferences,clearViewPreferences} from '../ui/preferences-ui.js';
import {setStatus} from '../ui/components.js';
import {archiveFile} from './archive.js';
import {showOriginal} from './original-view.js';
import {drawSourceBox} from './scan-geometry.js';
import {rotateCanvas} from './scan-adapter.js';
import {scanContext,loadScan,startScan,checkpointPage,finalizeScan} from './scan.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {catalogFor,manualContext} from './manual.js';
import {readStructured} from './structured.js';
import {listImports,loadImport,stageImport,saveImportReview,commitImport,previewRow} from './import.js';
const $=id=>document.getElementById('si-'+id);
const node=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
const opt=(label,value)=>new Option(label,value);
export function initStructuredImport(){
 let scan=null,scanAbort=null,previewAbort=null,session=null,model=null,context=null,catalog=[],cards=new Map(),dirty=new Set(),timer=null,epoch=0,busy=false,repoRevision=null,lastActivity=Date.now();
 const status=(t,state='neutral')=>setStatus($('status'),t,state);
 function clearScan(){scanAbort?.abort();previewAbort?.abort();scanAbort=previewAbort=null;scan=null;$('scan-controls').hidden=true;$('scan-image').replaceChildren();$('scan-checkpoints').replaceChildren();$('scan-state').textContent='';$('scan-progress').value=0;$('scan-file').value='';$('scan-doc').replaceChildren();$('scan-jobs').replaceChildren();}
 function lock(){epoch++;clearViewPreferences(document.getElementById('structured-lab'));clearTimeout(timer);clearScan();session?.lock();session=null;model=null;context=null;catalog=[];cards.clear();dirty.clear();repoRevision=null;$('work').hidden=true;$('pass').value='';$('fiction').checked=false;$('file').value='';$('profile').replaceChildren();$('batches').replaceChildren();$('rows').replaceChildren();$('summary').textContent='';$('confirm').checked=false;status('Repository gesperrt.');}
 const check=g=>{if(g!==epoch||!session)throw Error('Sitzung beendet');};
 const subject=()=>{if(!session||!$('fiction').checked||!$('profile').value)throw Error('Fiktives Profil ausdrücklich wählen');return $('profile').value;};
 const run=fn=>async()=>{if(busy)return;busy=true;const g=epoch,controls=[...$('work').querySelectorAll('input,select,button'),$('unlock'),$('fiction')].filter(x=>x!==$('scan-pause')),states=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);try{await fn(g);}catch(e){if(g===epoch)status(e.message+' – letzter erfolgreich gesicherter Stand bleibt erhalten.');}finally{busy=false;controls.forEach((x,i)=>x.disabled=states[i]);if(g===epoch){for(const c of cards.values())c.showIssues();updateButtons();updateScanControls();}}};
 function updateButtons(){const enabled=!!model&&!busy;$('save').disabled=!enabled||!dirty.size;$('commit').disabled=!enabled||!!dirty.size;$('confirm').disabled=!enabled||!!dirty.size;}
 async function refreshList(g,selected=''){const sid=subject(),b=await listImports(session,sid),pref=await readPreferences(session,sid);check(g);applyViewPreferences(document.getElementById('structured-lab'),pref.preferences);$('batches').replaceChildren(opt('Import auswählen',''),...b.map(r=>opt(r.payload.format.toUpperCase()+' · '+r.payload.committed+'/'+r.payload.total+' · '+r.id.slice(0,8),r.id)));$('batches').value=selected;}
 function summary(){if(!model)return;const p=model.batch.payload;$('summary').textContent=p.committed+' / '+p.total+' bestätigt · '+model.rows.filter(r=>r.payload.status==='excluded').length+' ausgeschlossen · '+p.status;}
 function schedule(id){dirty.add(id);$('confirm').checked=false;status('Entwurfsänderung noch nicht gespeichert …');clearTimeout(timer);timer=setTimeout(()=>{if(!busy&&session&&dirty.size)saveAction();},800);updateButtons();}
 function render(){
  cards.clear();dirty.clear();$('rows').replaceChildren();$('confirm').checked=false;summary();
  for(const row of model.rows){
   const p=row.payload,c=node('article');c.className='card lab-row';const source=p.extracted.source;
   c.append(node('h3',(p.extracted.input.rawLabel||'Unbekannter Parameter')+' · '+(source.sheet??source.type)+' · '+(source.page?'Seite '+source.page+(source.line?' · Zeile '+source.line:' · manuell'):source.row?'Zeile '+source.row+' / Spalte '+source.column:source.path)));
   const original=node('details');original.append(node('summary','Originalfelder und Quellenposition'),node('pre',JSON.stringify({input:p.extracted.input,source,original:p.original,warnings:p.extracted.warnings},null,2)));c.append(original);
   let openedOriginal=false;const review=node('div');review.className='review-layout';
   if(source.coordinateSpace){
    const show=node('button','Originalseite mit Quellenposition öffnen'),fieldSelect=node('select'),visual=node('div'),caption=node('p');
    show.type='button';show.dataset.helpRef='si-original-open';fieldSelect.dataset.helpRef='si-original-position';fieldSelect.setAttribute('aria-label','Feldposition auswählen');fieldSelect.replaceChildren(opt('Zeilenposition',''),...Object.entries(source.fields??{}).map(([k,v])=>opt(k+' · '+v.precision,k)));
    show.onclick=run(async g=>{
     const sid=subject(),data=await session.readDocument(sid,p.documentId);previewAbort?.abort();previewAbort=new AbortController();
     try{check(g);const view=await showOriginal(data.bytes,data.document,{page:source.page,signal:previewAbort.signal});check(g);
      const f=source.fields?.[fieldSelect.value],box=f?f.box:source.box;if(view.node.tagName==='CANVAS')drawSourceBox(view.node,box);
      visual.replaceChildren(view.node);caption.textContent=view.caption+' · '+(f?f.precision:source.box?'Zeilenposition (näherungsweise)':'Seitenbezug ohne Feldposition');openedOriginal=true;
      const checkBox=c.querySelector('[data-field=originalReviewed]');if(checkBox)checkBox.disabled=false;
     }finally{data.bytes.fill(0);}
    });const pane=node('div');pane.className='review-original';pane.append(fieldSelect,show,caption,visual);review.append(pane);c.append(review);
   }
   if(p.status==='committed'){c.append(node('p','Bestätigt · '+p.observationId.slice(0,8)));$('rows').append(c);continue;}
   const inputs={},fields=node('div');fields.className='lab-fields';
   const field=(k,label,options=null,checkbox=false)=>{
    const l=node('label',label),x=node(options?'select':'input');if(options)x.replaceChildren(...options.map(([a,b])=>opt(a,b)));else{x.type=checkbox?'checkbox':'text';x.maxLength=500;x.autocomplete='off';}
    if(checkbox)x.checked=p.reviewInput[k]===true;else x.value=String(p.reviewInput[k]??'');
    x.dataset.field=k;x.dataset.helpRef='si-review-field';l.append(x);fields.append(l);inputs[k]=x;x.addEventListener('input',()=>{if(k!=='originalReviewed'&&inputs.originalReviewed)inputs.originalReviewed.checked=false;selected.checked=false;schedule(row.id);showIssues();});
   };
   field('rawLabel','Parameter');field('analyteId','Katalogzuordnung',[['Bitte wählen',''],['Unbekannter Originalparameter','UNKNOWN'],...catalog.map(d=>[d.displayName,d.analyteId])]);
   field('parameterConfirmed','Parameterzuordnung geprüft',null,true);
   field('rawValue','Messwert');field('valueMode','Wertart',[['Automatisch','auto'],['Qualitativ','qualitative'],['Fehlt','missing'],['Unlesbar','unreadable']]);
   field('decimal','Zahlenformat',[['Automatisch','auto'],['Dezimalkomma','comma'],['Dezimalpunkt','dot'],['Tausenderkomma','group-comma'],['Tausenderpunkt','group-dot']]);
   field('rawUnit','Einheit');field('unitConfirmed','Einheit abgeschrieben und geprüft',null,true);
   field('rawDate','Entnahme');field('datePrecision','Datumsgenauigkeit',[['Tag','exact-day'],['Zeit','exact-time'],['Geschätzt','estimated'],['Unbekannt','unknown']]);
   field('rawReportDate','Befund-/Druckdatum');field('rawReference','Originalreferenz');field('lower','Untergrenze');field('upper','Obergrenze');
   for(const [k,l] of [['lowerInclusive','Untergrenze inklusive'],['upperInclusive','Obergrenze inklusive'],['referenceApplicable','Referenz anwendbar']])field(k,l,[['Unbekannt',''],['Ja','true'],['Nein','false']]);
   field('rawFlag','Originalkennzeichnung');field('labFlag','Geprüfte Laborkennzeichnung',[['Unbekannt','UNKNOWN'],['Niedrig','LOW'],['Hoch','HIGH'],['Keine','NONE']]);
   field('sampleCode','Probenkennung');field('sampleId','Probe (optional)',[['Neue separate Probe',''],...context.samples.map(s=>[(s.payload.collectedAt??'Unbekannt')+' · '+s.id.slice(0,8),s.id])]);
   field('separateSample','Gleichartiger Wert am selben Tag: ausdrücklich separate Probe',null,true);
   if(p.extracted.warnings.some(w=>w.endsWith('FORMULA_CACHE')||w.endsWith('FORMULA_MISSING')))field('formulaReviewed','Formelhinweis geprüft / fehlenden Rohwert manuell belegt',null,true);
   if(source.coordinateSpace){field('reviewLocation','Geprüfte Originalposition (Seite/Zeile oder eigener Hinweis)');field('originalReviewed','Original, Feldzuordnung und Abschrift geprüft',null,true);inputs.originalReviewed.disabled=!p.reviewInput.originalReviewed;}
   if(source.coordinateSpace){review.append(fields);}else c.append(fields);
   const excluded=node('input');excluded.type='checkbox';excluded.checked=p.status==='excluded';excluded.dataset.field='excluded';excluded.dataset.helpRef='si-row-exclude';const ex=node('label','Zeile ausschließen (wieder aufnehmbar)');ex.append(excluded);
   const selected=node('input');selected.type='checkbox';selected.dataset.field='selected';selected.dataset.helpRef='si-row-select';const sel=node('label','Für Teilbestätigung auswählen');sel.append(selected);
   const issue=node('p');issue.className='ui-feedback';c.append(issue,ex,sel);
   const values=()=>{const v={...p.reviewInput};for(const [k,x] of Object.entries(inputs))v[k]=x.type==='checkbox'?x.checked:x.value;for(const k of ['lowerInclusive','upperInclusive','referenceApplicable'])v[k]=v[k]===''?null:v[k]==='true';return v;};
   function showIssues(){if(inputs.originalReviewed)inputs.originalReviewed.disabled=!openedOriginal&&!inputs.originalReviewed.checked;try{const result=previewRow(row,context,values());setStatus(issue,result.issues.map(x=>x.code+(x.blockingScope==='commit'?' (blockiert)':'')).join(' · ')||'Technische Prüfung ohne Hinweis',result.issues.some(x=>x.blockingScope==='commit')?'warning':'neutral');selected.disabled=excluded.checked||result.issues.some(x=>x.blockingScope==='commit')||result.checked.sameDate&&!values().separateSample;}catch(e){setStatus(issue,e.message,'error');selected.disabled=true;}if(selected.disabled)selected.checked=false;}
   excluded.onchange=()=>{selected.checked=false;schedule(row.id);showIssues();};selected.onchange=()=>{$('confirm').checked=false;};
   cards.set(row.id,{values,excluded,selected,showIssues});showIssues();$('rows').append(c);
  }
  updateButtons();
 }
 async function load(g,batchId){const sid=subject();repoRevision=await session.revision();const [m,c,defs]=await Promise.all([loadImport(session,sid,batchId),manualContext(session,sid),catalogFor(session,sid)]);check(g);if(await session.revision()!==repoRevision)throw Error('Datenbestand geändert; erneut öffnen');check(g);model=m;context=c;catalog=defs;render();await refreshList(g,batchId);}
 async function save(g){clearTimeout(timer);if(!dirty.size)return;const sid=subject(),changes=[...dirty].map(id=>{const r=model.rows.find(r=>r.id===id),c=cards.get(id);return {id,revision:r.revision,input:c.values(),excluded:c.excluded.checked};});
  const controls=[...$('rows').querySelectorAll('input,select'),$('profile'),$('batches')];const disabled=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);
  try{const b=await saveImportReview(session,sid,model.batch.id,model.batch.revision,changes,repoRevision);check(g);repoRevision+=changes.length+1;model.batch=b;for(const change of changes){const r=model.rows.find(r=>r.id===change.id);r.revision++;r.payload.reviewInput=change.input;r.payload.reviewMappingVersion=previewRow(r,context,change.input).d.observation.mappingVersion;r.payload.status=change.excluded?'excluded':'open';dirty.delete(change.id);}status('Entwurf lokal verschlüsselt gespeichert.');summary();}
  finally{if(g===epoch){controls.forEach((x,i)=>x.disabled=disabled[i]);for(const c of cards.values())c.showIssues();}}
 }
 const saveAction=run(save);$('save').onclick=saveAction;
 $('unlock').onclick=run(async g=>{if(!$('fiction').checked)throw Error('Fiktive Daten bestätigen');const pass=$('pass').value;$('pass').value='';const s=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(g!==epoch){s.lock();return;}session?.lock();session=s;const profiles=await s.profiles();check(g);clearScan();model=null;context=null;cards.clear();dirty.clear();$('rows').replaceChildren();$('summary').textContent='';$('batches').replaceChildren();$('profile').replaceChildren(opt('Profil wählen',''),...profiles.map(p=>opt(p.payload.label,p.id)));$('work').hidden=false;status('Repository geöffnet.');});
 $('lock').onclick=lock;document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});addEventListener('hashchange',()=>{if(location.hash!=='#structured-lab')lock();});for(const e of ['input','pointerdown','keydown'])document.addEventListener(e,()=>lastActivity=Date.now(),{passive:true});setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
 $('profile-new').onclick=run(async g=>{if(!session||!$('fiction').checked||dirty.size)throw Error('Testumgebung bestätigen und Entwurf sichern');const p=await session.commit({type:'createProfile',label:'Import-Testprofil'},await session.revision());check(g);$('profile').add(opt(p.payload.label,p.id));$('profile').value=p.id;model=null;cards.clear();$('rows').replaceChildren();$('summary').textContent='';await refreshList(g);await refreshScanList(g);});
 $('profile').onchange=run(async g=>{if(dirty.size){$('profile').value=model.batch.subjectId;throw Error('Offenen Entwurf zuerst speichern');}model=null;cards.clear();$('rows').replaceChildren();$('summary').textContent='';$('confirm').checked=false;clearScan();clearViewPreferences(document.getElementById('structured-lab'));if($('profile').value){await refreshList(g);await refreshScanList(g);}else $('batches').replaceChildren();});
 $('load').onclick=run(async g=>{if(dirty.size)throw Error('Offenen Entwurf zuerst speichern');await load(g,$('batches').value);status('Gesicherte Vorschau geöffnet.');});
 $('stage').onclick=run(async g=>{if(dirty.size)throw Error('Offenen Entwurf zuerst speichern');const sid=subject(),file=$('file').files[0];status('Datei wird lokal gelesen …');const rev=await session.revision();const parsed=await readStructured(file,{delimiter:$('delimiter').value,sheet:$('sheet').value,headerRow:+$('header').value,startRow:+$('start').value,endRow:+$('end').value});check(g);if(subject()!==sid)throw Error('Profil geändert');try{const r=await stageImport(session,sid,parsed,rev);check(g);await load(g,r.batch.id);status(r.duplicate?'Identische Datei bereits vorhanden – bestehender Import geöffnet.':'Original und Importentwurf verschlüsselt gespeichert.');}finally{parsed.bytes.fill(0);$('file').value='';}});
 $('commit').onclick=run(async g=>{if(dirty.size||!$('confirm').checked)throw Error('Gesicherte Auswahl ausdrücklich bestätigen');const sid=subject(),ids=[...cards].filter(([,c])=>c.selected.checked).map(([id])=>id);await commitImport(session,sid,model.batch.id,model.batch.revision,ids,repoRevision,'BESTÄTIGEN');check(g);await load(g,model.batch.id);status(ids.length+' ausgewählte synthetische Messungen atomar gespeichert.');});
 function invalidateImport(){if(model){model=null;context=null;cards.clear();dirty.clear();$('rows').replaceChildren();$('summary').textContent='';$('confirm').checked=false;updateButtons();}}
 async function refreshScanList(g,selected=''){
  const c=await scanContext(session,subject());check(g);const doc=$('scan-doc').value;
  $('scan-doc').replaceChildren(opt('Original wählen',''),...c.documents.map(d=>opt(d.payload.name+' · '+d.id.slice(0,8),d.id)));$('scan-doc').value=doc;
  $('scan-jobs').replaceChildren(opt('Auftrag auswählen',''),...c.jobs.map(j=>opt(j.payload.status+' · '+j.payload.pageCount+' Seiten · '+(c.documents.find(d=>d.id===j.payload.documentId)?.payload.name??j.id.slice(0,8)),j.id)));$('scan-jobs').value=selected;
 }
 function updateScanControls(){
  const open=scan?.job.payload.status==='open';for(const k of ['page-run','run','finalize'])$('scan-'+k).disabled=!open||busy;
  $('scan-pause').disabled=!scanAbort;
  if(scan?.job.payload.status==='staged')$('scan-finalize').disabled=busy;
 }
 function renderScan(keepPage=null){
  const n=scan.job.payload.pageCount,pages=scan.pages,old=keepPage??+$('scan-page').value;
  $('scan-controls').hidden=false;$('scan-page').replaceChildren(...Array.from({length:n},(_,i)=>opt('Seite '+(i+1)+(pages.some(p=>p.payload.page===i+1)?' · gesichert':''),String(i+1))));
  $('scan-page').value=String(old>=1&&old<=n?old:pages.length<n?Array.from({length:n},(_,i)=>i+1).find(p=>!pages.some(x=>x.payload.page===p)):1);
  $('scan-state').textContent=pages.length+' / '+n+' Seiten verschlüsselt gesichert · '+pages.reduce((m,p)=>m+p.payload.candidates.length,0)+' Prüfkandidaten · '+scan.job.payload.status;
  $('scan-progress').value=100*pages.length/n;$('scan-checkpoints').replaceChildren(...pages.map(p=>{const el=node('details');el.append(node('summary','Seite '+p.payload.page+' · '+p.payload.method+' · '+p.payload.rotation+'° · '+p.payload.candidates.length+' Kandidaten'),node('pre',p.payload.lines.map(l=>l.text).join('\n')||'Manueller Fallback / kein erkannter Text'));return el;}));updateScanControls();
 }
 async function openScan(g,id){const c=await loadScan(session,subject(),id);check(g);scan=c;$('scan-image').replaceChildren();renderScan();await refreshScanList(g,id);$('scan-doc').value=c.doc.id;}
 $('scan-upload').onclick=run(async g=>{if(dirty.size)throw Error('Offenen Entwurf zuerst speichern');invalidateImport();const s=subject(),r=await archiveFile(session,s,$('scan-file').files[0],await session.revision());check(g);$('scan-file').value='';await refreshScanList(g,scan?.job.id);$('scan-doc').value=r.document.id;status(r.duplicate?'Identisches Original bereits archiviert.':'Original verschlüsselt archiviert.');});
 $('scan-start').onclick=run(async g=>{if(dirty.size)throw Error('Offenen Entwurf zuerst speichern');invalidateImport();const s=subject();scanAbort=new AbortController();updateScanControls();try{const j=await startScan(session,s,$('scan-doc').value,await session.revision(),{signal:scanAbort.signal});check(g);await openScan(g,j.id);status('Erkennungsauftrag geöffnet.');}finally{scanAbort=null;}});
 $('scan-load').onclick=run(async g=>{if(dirty.size)throw Error('Offenen Entwurf zuerst speichern');await openScan(g,$('scan-jobs').value);status('Gesicherte Seiten wieder geöffnet.');});
 $('scan-preview').onclick=run(async g=>{if(!scan)throw Error('Erkennungsauftrag öffnen');const data=await session.readDocument(subject(),scan.doc.id);previewAbort?.abort();previewAbort=new AbortController();try{check(g);const view=await showOriginal(data.bytes,data.document,{page:+$('scan-page').value,signal:previewAbort.signal});check(g);const c=view.node.tagName==='CANVAS'?rotateCanvas(view.node,+$('scan-rotation').value):view.node;$('scan-image').replaceChildren(c);}finally{data.bytes.fill(0);}});
 $('scan-page').onchange=()=>{const p=scan?.pages.find(p=>p.payload.page===+$('scan-page').value);$('scan-image').replaceChildren();if(p){$('scan-rotation').value=String(p.payload.rotation);$('scan-mode').value=p.payload.mode;$('scan-manual').value=String(p.payload.manualRows);}};
 $('scan-pause').onclick=()=>{scanAbort?.abort();status('Pause angefordert. Bereits gesicherte Seiten bleiben erhalten.');};
 async function process(g,all){
  if(!scan||scan.job.payload.status!=='open'||dirty.size)throw Error('Offenen Scanauftrag wählen; Importentwurf zuerst sichern');
  invalidateImport();const sid=subject(),jobId=scan.job.id,options={rotation:+$('scan-rotation').value,mode:$('scan-mode').value,manualRows:+$('scan-manual').value},pages=all?Array.from({length:scan.job.payload.pageCount},(_,i)=>i+1).filter(p=>!scan.pages.some(x=>x.payload.page===p)):[+$('scan-page').value];
  scanAbort=new AbortController();const signal=scanAbort.signal;updateScanControls();
  try{for(const page of pages){if(signal.aborted)break;status('Seite '+page+' wird lokal verarbeitet …');
    await checkpointPage(session,sid,jobId,page,await session.revision(),{...options,signal,progress:(m,p)=>{if(g===epoch&&!signal.aborted){$('scan-state').textContent='Seite '+page+' · '+m;$('scan-progress').value=100*(scan.pages.length-(scan.pages.some(x=>x.payload.page===page)?1:0)+p/100)/scan.job.payload.pageCount;}}});
    check(g);scan=await loadScan(session,sid,jobId);check(g);renderScan(page);
   }if(g===epoch)status(signal.aborted?'Pausiert – gesicherte Seiten bleiben erhalten.':'Seiten lokal verschlüsselt gesichert.');
  }catch(e){if(g===epoch){if(signal.aborted)status('Pausiert – letzter gesicherter Seitenstand bleibt erhalten.');else{status(e.message+' – Seite erneut verarbeiten oder manuellen Fallback wählen.','error');}}}
  finally{if(g===epoch){scanAbort=null;renderScan();}}
 }
 $('scan-page-run').onclick=run(g=>process(g,false));$('scan-run').onclick=run(g=>process(g,true));
 $('scan-finalize').onclick=run(async g=>{if(!scan||dirty.size)throw Error('Erkennungsauftrag öffnen und Entwurf sichern');const id=subject(),batch=await finalizeScan(session,id,scan.job.id,await session.revision());check(g);await openScan(g,scan.job.id);await load(g,batch.id);status('Gesicherte Seiten zur Originalprüfung geöffnet. Keine Messung bestätigt.');});
 updateButtons();updateScanControls();
}
