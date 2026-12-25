import {setStatus} from '../ui/components.js';
import {repositoryExists,createRepository,openRepository,previewRestore,previewLegacyMigration} from './repository.js';
import {previewLegacyReset} from './vault.js';
import {MAX_BACKUP_BYTES} from './backup.js';
const $=id=>document.getElementById('backup-'+id);
const flags=['restore-controls','legacy-controls','delete-controls','legacy-reset-controls'];
const summaryText=s=>s.revisions+' Revisionen · '+s.profiles.length+' Profile · '+s.documentBytes+' Dokumentbytes · Schema '+s.schemaVersion+' · '+Object.entries(s.kinds).map(([k,n])=>k+': '+n).join(', ')+(s.from?' · '+s.from.slice(0,10)+' bis '+s.to.slice(0,10):'');
export function initBackup(){
 let session=null,restore=null,legacy=null,deletion=null,legacyReset=null,busy=false,epoch=0,lastActivity=Date.now(),targets=[];
 function clearPlans(){restore?.cancel();legacy?.cancel();deletion?.cancel();legacyReset?.cancel();restore=legacy=deletion=legacyReset=null;for(const f of flags)$(f).hidden=true;}
 function lock(){
   epoch++;session?.lock();session=null;clearPlans();targets=[];$('summary').textContent='Repository gesperrt';$('actions').hidden=$('delete-section').hidden=true;$('delete-target').replaceChildren();setStatus($('status'),'');
   for(const input of document.querySelectorAll('#backup input')){if(input.type==='checkbox')input.checked=false;else input.value='';}
 }
 async function refresh(g){
   if(!session||g!==epoch)return;
   const s=await session.summary(),list=await session.deletionTargets();if(g!==epoch)return;
   $('summary').textContent=summaryText(s);targets=list;$('actions').hidden=$('delete-section').hidden=false;
   const select=$('delete-target');select.replaceChildren(new Option('Gesamten Repository-Tresor zurücksetzen','reset'));
   for(let i=0;i<targets.length;i++){const t=targets[i];select.add(new Option(t.label+' · '+t.kind+' · Revision '+t.revision,String(i)));}
 }
 function run(fn){return async()=>{
   if(busy)return;busy=true;const g=epoch;setStatus($('status'),'Verarbeitung läuft …');
   try{await fn(g);if(g===epoch&&$('status').textContent==='Verarbeitung läuft …')$('status').textContent='Vorgang abgeschlossen.';}
   catch(e){if(g===epoch)setStatus($('status'),e?.message??'Vorgang fehlgeschlagen','error');}
   finally{busy=false;}
 };}
 function adopt(next,g){if(g!==epoch||document.hidden){next.lock();return false;}session?.lock();session=next;return true;}
 $('unlock').onclick=run(async g=>{const pass=$('vault-pass').value;$('vault-pass').value='';const next=await (await repositoryExists()?openRepository(pass):createRepository(pass));if(adopt(next,g))await refresh(g);});
 $('lock').onclick=lock;
 document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});
 addEventListener('hashchange',()=>{if(location.hash!=='#backup')lock();});
 for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>lastActivity=Date.now(),{passive:true});
 setInterval(()=>{if((session||restore||legacy||legacyReset)&&Date.now()-lastActivity>300000)lock();},1000);
 $('demo').onclick=run(async g=>{if(!session)throw Error('Repository gesperrt');await session.commit({type:'createProfile',label:'Synthetisches Testprofil'},await session.revision());await refresh(g);});
 $('export').onclick=run(async g=>{
   if(!session||!$('local').checked)throw Error('Lokalen Speicherort bestätigen');
   const pass=$('export-pass').value;$('export-pass').value='';const bytes=await session.backup(pass);if(g!==epoch)return;
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'})),a=document.createElement('a');
   a.href=url;a.download='Turtlewatch-synthetisch.turtlewatch-backup';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
   $('status').textContent='Verschlüsselte Datei erstellt. Lokalen Speicherort und Wiederherstellbarkeit selbst prüfen; Download ist keine Sicherungsbestätigung.';
 });
 $('schema').onclick=run(async g=>{
   if(!session)throw Error('Repository gesperrt');
   if(!confirm('Vor Migration eine verschlüsselte Sicherung erstellen. Schema 2 jetzt anwenden?'))return;
   await session.migrateSchema('MIGRIEREN',await session.revision());await refresh(g);
 });
 $('preview').onclick=run(async g=>{
   clearPlans();const file=$('file').files[0];if(!file||file.size>MAX_BACKUP_BYTES)throw Error('Gültige lokale Sicherungsdatei wählen');
   const pass=$('import-pass').value;$('import-pass').value='';const next=await previewRestore(new Uint8Array(await file.arrayBuffer()),pass);
   if(g!==epoch){next.cancel();return;}restore=next;$('preview-info').textContent=summaryText(next.summary)+(next.summary.targetExists?' · Ziel vorhanden und wird vollständig ersetzt':' · Neues Ziel')+' · Kein Merge. Vor Ersatz bestehende Sicherung erstellen. Sicherungs-Passphrase erneut eingeben.';$('restore-controls').hidden=false;
 });
 // Require the independent backup passphrase again at execution.
 $('restore').onclick=run(async g=>{
   if(!restore)throw Error('Keine geprüfte Sicherung');
   const backupPass=$('import-pass').value,currentPass=$('current-pass').value,newPass=$('new-pass').value,confirmation=$('confirm').value;
   $('import-pass').value=$('current-pass').value=$('new-pass').value=$('confirm').value='';
   const next=await restore.restore({backupPass,currentPass,newPass,confirmation});clearPlans();if(adopt(next,g))await refresh(g);
 });
 $('cancel').onclick=()=>{clearPlans();$('status').textContent='Vorgang abgebrochen.';};
 $('legacy-preview').onclick=run(async g=>{
   clearPlans();const pass=$('legacy-pass').value;$('legacy-pass').value='';const next=await previewLegacyMigration(pass);
   if(g!==epoch){next.cancel();return;}legacy=next;$('legacy-info').textContent=next.summary.legacyRevisions+' alte Revisionen; Quelle bleibt erhalten. Alte Passphrase erneut eingeben.';$('legacy-controls').hidden=false;
 });
 $('legacy-run').onclick=run(async g=>{
   if(!legacy)throw Error('Keine geprüfte Migration');const legacyPass=$('legacy-pass').value,newPass=$('legacy-new').value,confirmation=$('legacy-confirm').value;
   $('legacy-pass').value=$('legacy-new').value=$('legacy-confirm').value='';
   const next=await legacy.migrate({legacyPass,newPass,confirmation});clearPlans();if(adopt(next,g))await refresh(g);
 });
 $('legacy-cancel').onclick=()=>{clearPlans();$('status').textContent='Migration abgebrochen.';};
 $('legacy-reset-preview').onclick=run(async g=>{
   clearPlans();const pass=$('legacy-reset-pass').value;$('legacy-reset-pass').value='';const next=await previewLegacyReset(pass);
   if(g!==epoch){next.cancel();return;}legacyReset=next;$('legacy-reset-info').textContent=next.summary.revisions+' Revisionen des alten Testtresors werden gelöscht. Externe Sicherungen bleiben erhalten.';$('legacy-reset-controls').hidden=false;
 });
 $('legacy-reset-run').onclick=run(async()=>{
   if(!legacyReset)throw Error('Keine Löschvorschau');const confirmation=$('legacy-reset-confirm').value;$('legacy-reset-confirm').value='';
   await legacyReset.execute(confirmation);clearPlans();$('status').textContent='Alter Testtresor gelöscht. Neue Repository-Daten bleiben unverändert; App neu öffnen.';
 });
 $('legacy-reset-cancel').onclick=()=>{clearPlans();$('status').textContent='Legacy-Löschung abgebrochen.';};
 $('delete-preview').onclick=run(async g=>{
   if(!session)throw Error('Repository gesperrt');clearPlans();
   const selected=$('delete-target').value,t=targets[Number(selected)];
   const request=selected==='reset'?{type:'reset'}:t.kind==='Profile'?{type:'profile',subjectId:t.subjectId}:{type:'entity',id:t.id,subjectId:t.subjectId,dataClass:t.dataClass};
   const next=await session.previewDeletion(request);if(g!==epoch){next.cancel();return;}
   deletion=next;const s=next.summary;$('delete-info').textContent=s.entities+' Entitäten, '+s.revisions+' Revisionen, '+s.chunks+' Dokumentblöcke · '+Object.entries(s.kinds).map(([k,n])=>k+': '+n).join(', ')+' · Erhaltene Messungen nach Quelllöschung: '+(s.preservedObservations??0)+' · Externe Sicherungen bleiben bestehen.';$('delete-controls').hidden=false;
 });
 $('delete-run').onclick=run(async g=>{
   if(!deletion)throw Error('Keine Löschvorschau');const confirmation=$('delete-confirm').value;$('delete-confirm').value='';
   await deletion.execute(confirmation);clearPlans();if(!await repositoryExists()){lock();$('status').textContent='Repository zurückgesetzt; der separate Legacy-Tresor bleibt unverändert.';}else await refresh(g);
 });
 $('delete-cancel').onclick=()=>{clearPlans();$('status').textContent='Löschung abgebrochen.';};
}
