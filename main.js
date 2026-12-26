import {initAnalysis} from './analysis/ui.js';
import {initSimulation} from './simulation/ui.js';
import {initOnboarding} from './onboarding.js';
import {initCalendar} from './calendar/ui.js';
import {initContext} from './context/ui.js';
import {initTreatment} from './treatment/ui.js';
import {initDaily} from './daily/ui.js';
import {initPreferences} from './ui/preferences-ui.js';
import {initHelp} from './ui/help-ui.js';
import {initShell,setStatus} from './ui/components.js';
import {initArchive} from './lab/archive-ui.js';
import {initStructuredImport} from './lab/import-ui.js';
import {initManualLab} from './lab/manual-ui.js';
import {initBackup} from './core/backup-ui.js';
import {initLab} from './lab/ui.js';
import {makeTestRecord} from './core/contracts.js';
import {exists,initialize,unlock} from './core/vault.js';
import {clearSharedRepository,repositoryExists,createRepository,openRepository} from './core/repository.js';
const $=id=>document.getElementById(id);
const modules=['Hauptdashboard','Tagesdokumentation','Befindenserfassung','Symptomverfolgung','Kalender','Dreimonatsverlauf','Medikamente','Supplementierung','Einflussfaktoren','Labor-Datenintegration','Befunderkennung','OCR/PDF','Parameterkatalog','Befundarchiv','Laboranalyse','Physiologische Simulation','Prognose','Prognosearchiv','Ist-Soll-Abweichung','Adaptives Lernen','Datenqualität','Wissensdatenbank','Modellversionierung','Import/Export','Backup/Restore','Einstellungen/Profile','Modulhilfe','PWA/Updates'];
let session=null,hasVault=false,busy=false,epoch=0,lastActivity=Date.now(),failedAt=0;
let selectedProfileId=null,centralRepository=null;
function route(){
  const target=location.hash.slice(1)||'dashboard';const valid=['onboarding','dashboard','daily','calendar','treatment','context','vault','lab','structured-lab','manual-lab','archive-lab','analysis','simulation','backup','modules','settings'].includes(target)?target:'dashboard';
  document.querySelectorAll('.view').forEach(el=>el.hidden=el.id!==valid);
  document.querySelectorAll('#primary-nav a, #nav a').forEach(a=>a.getAttribute('href')==='#'+valid?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  document.body.classList.toggle('onboarding-mode',valid==='onboarding');
}
window.addEventListener('hashchange',route);route();initShell();
initLab();
initManualLab();
initStructuredImport();
initArchive();
initBackup();
initPreferences();
initDaily();
initCalendar();
initTreatment();
initContext();
initAnalysis();
initSimulation();
initOnboarding();
initHelp();
const autoUnlock={daily:['dy-unlock','dy-work'],calendar:['cal-unlock','cal-work'],treatment:['tr-unlock','tr-work'],context:['cx-unlock','cx-work'],'structured-lab':['si-unlock','si-work'],'manual-lab':['ml-unlock','ml-work'],'archive-lab':['ar-unlock','ar-work'],analysis:['an-unlock','an-work'],simulation:['sim-unlock','sim-work'],settings:['pref-unlock','pref-work']};
window.addEventListener('hashchange',()=>{
  const entry=autoUnlock[location.hash.slice(1)];
  if(!entry||!document.body.classList.contains('shared-repository-active')||!selectedProfileId)return;
  setTimeout(()=>{
    const button=$(entry[0]),work=$(entry[1]);
    if(button&&work?.hidden&&!button.disabled)button.click();
    setTimeout(applySelectedProfile,250);
  },50);
});
for(const name of modules){const el=document.createElement('article'),title=document.createElement('h2'),state=document.createElement('span');title.textContent=name;state.textContent=name==='Physiologische Simulation'?'SARAH · synthetischer Forschungsbetrieb':name==='Laboranalyse'?'Technischer Testbetrieb · Fachprüfung offen':['Hauptdashboard','Tagesdokumentation','Befindenserfassung','Symptomverfolgung','Medikamente','Supplementierung','Einflussfaktoren','Einstellungen/Profile','Modulhilfe','PWA/Updates','Labor-Datenintegration','Befunderkennung','OCR/PDF','Parameterkatalog','Backup/Restore','Import/Export','Laboranalyse'].includes(name)?'Grundgerüst · nicht abgenommen':'Geplant';el.append(title,state);$('module-list').append(el);}
function renderAuth(){
  $('auth').hidden=!!session;$('vault-open').hidden=!session;$('lock').hidden=!session;$('vault-status').textContent=session?'Testtresor geöffnet':'Gesperrt';
  $('auth-title').textContent=hasVault?'Testtresor entsperren':'Testtresor initialisieren';$('auth-button').textContent=hasVault?'Entsperren':'Testtresor anlegen';
}
function lock(){epoch++;session?.lock();session=null;$('passphrase').value='';$('demo-result').textContent='';setStatus($('vault-message'),'');renderAuth();}
$('lock').onclick=lock;
async function loadCentralProfile(repo){
  const select=$('vault-profile');if(!select)return;
  const profiles=await repo.profiles();
  select.replaceChildren(new Option('Profil wählen',''),...profiles.map(p=>new Option(p.payload.label+' · '+p.id.slice(0,8),p.id)));
  selectedProfileId=selectedProfileId&&profiles.some(p=>p.id===selectedProfileId)?selectedProfileId:(profiles[0]?.id??null);
  if(selectedProfileId){select.value=selectedProfileId;document.body.classList.add('profile-selected');window.dispatchEvent(new Event('turtlewatch-profile-selected'));}
  $('vault-profile-status').textContent=profiles.length?'Aktives Profil für alle Module ausgewählt.':'Noch kein Profil vorhanden. Bitte ein Profil anlegen.';
}
$('vault-profile').onchange=()=>{selectedProfileId=$('vault-profile').value||null;if(selectedProfileId){document.body.classList.add('profile-selected');window.dispatchEvent(new Event('turtlewatch-profile-selected'));}else document.body.classList.remove('profile-selected');};
$('vault-profile-new').onclick=async()=>{if(!centralRepository)return;try{const label=$('vault-profile-label').value.trim()||'Mein Profil';const profile=await centralRepository.commit({type:'createProfile',label},await centralRepository.revision());$('vault-profile-label').value='';await loadCentralProfile(centralRepository);selectedProfileId=profile.id;$('vault-profile').value=profile.id;document.body.classList.add('profile-selected');window.dispatchEvent(new Event('turtlewatch-profile-selected'));}catch(error){$('vault-profile-status').textContent=error?.message||'Profil konnte nicht angelegt werden.';}};
window.addEventListener('hashchange',async()=>{if(location.hash!=='#vault'){if(session)lock();return;}if(!session){try{hasVault=await exists();renderAuth();}catch{}}});
// iPad/WebViews may emit visibilitychange during an in-app hash/module switch.
// Keep the shared repository session for that case; clear it only on a real
// page lifecycle exit so a module switch never asks for the passphrase again.
document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});
window.addEventListener('pagehide',()=>{clearSharedRepository();centralRepository=null;selectedProfileId=null;});
const repositoryViews=['daily','calendar','treatment','context','structured-lab','manual-lab','archive-lab','analysis','simulation','settings'];
const profileSelectIds=['dy-profile','cal-profile','tr-profile','cx-profile','si-profile','ml-profile','ar-profile','an-profile','sim-profiles','pref-profile'];
function applySelectedProfile(){
  if(!selectedProfileId)return;
  for(const id of profileSelectIds){const select=$(id);if(!select)continue;if([...select.options].some(o=>o.value===selectedProfileId)&&select.value!==selectedProfileId){select.value=selectedProfileId;select.dispatchEvent(new Event('change',{bubbles:true}));}}
}
function concealModuleVaultControls(){
  for(const viewId of repositoryViews){
    const view=$(viewId);if(!view)continue;
    view.querySelectorAll('input[type="password"]').forEach(input=>{input.hidden=true;input.closest('label')?.setAttribute('hidden','');view.querySelector(`label[for="${input.id}"]`)?.setAttribute('hidden','');});
    view.querySelectorAll('input[id$="-fiction"]').forEach(input=>{input.hidden=true;input.closest('label')?.setAttribute('hidden','');});
    view.querySelector('[id$="-unlock"]')?.setAttribute('hidden','');
    view.querySelectorAll('select[id$="-profile"],#sim-profiles').forEach(select=>{select.hidden=true;select.closest('label')?.setAttribute('hidden','');});
    view.querySelectorAll('button[id$="-profile-new"],#sim-profile-new').forEach(button=>button.hidden=true);
    const status=view.querySelector('[id$="-status"]');if(status&&!status.textContent)status.textContent='Tresor auf der Startseite öffnen; danach Profil wählen.';
  }
}
concealModuleVaultControls();
new MutationObserver(applySelectedProfile).observe(document.body,{childList:true,subtree:true});
window.addEventListener('turtlewatch-repository-unlocked',()=>{
  document.body.classList.add('shared-repository-active');
  for(const viewId of repositoryViews){
    const view=$(viewId);if(!view)continue;
    view.querySelectorAll('input[type="password"]').forEach(input=>{
      input.value='';input.placeholder='Nur beim ersten Öffnen erforderlich';input.setAttribute('aria-label','Passphrase nur beim ersten Öffnen erforderlich');
    });
    view.querySelectorAll('input[id$="-fiction"]').forEach(input=>{input.checked=true;});
  }
  applySelectedProfile();
});
window.addEventListener('turtlewatch-profile-selected',()=>{document.body.classList.add('profile-selected');applySelectedProfile();});
window.addEventListener('turtlewatch-repository-locked',()=>document.body.classList.remove('shared-repository-active'));
for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>lastActivity=Date.now(),{passive:true});
// Keep iPad/Safari form focus when a synchronous status or draft update runs.
// Some embedded WebViews dismiss the keyboard if the active control briefly loses focus.
document.addEventListener('input',event=>{
  const field=event.target;
  if(!(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement))return;
  requestAnimationFrame(()=>{
    if(!document.hidden&&field.isConnected&&!field.disabled&&document.activeElement!==field){
      try{field.focus({preventScroll:true});}catch{field.focus();}
    }
  });
},true);
setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
$('auth-form').onsubmit=async e=>{
  e.preventDefault();if(busy)return;if(Date.now()-failedAt<1500){setStatus($('vault-message'),'Bitte kurz warten.','warning');return;}
  const pass=$('passphrase').value;$('passphrase').value='';busy=true;$('auth-button').disabled=true;const generation=epoch;
  try{const next=hasVault?await unlock(pass):await initialize(pass);hasVault=true;
    const repo=await (await repositoryExists()?openRepository(pass):createRepository(pass));
    centralRepository=repo;
    await loadCentralProfile(repo);
    if(epoch!==generation||document.hidden){next.lock();return;}session=next;lastActivity=Date.now();setStatus($('vault-message'),'');renderAuth();
  }catch(e){failedAt=Date.now();setStatus($('vault-message'),e.message,'error');try{hasVault=await exists();}catch{}renderAuth();}
  finally{busy=false;$('auth-button').disabled=false;}
};
async function demo(save){
  if(!session||busy)return;busy=true;const generation=epoch,s=session;$('save-demo').disabled=$('read-demo').disabled=true;
  try{let r=await s.read();if(save){r=makeTestRecord('Synthetischer Testwert',r);await s.save(r,r.revision-1);}
    if(generation===epoch)$('demo-result').textContent=r?'Testwert: '+r.payload+' · Revision '+r.revision:'Noch kein Datensatz vorhanden.';
  }catch(e){if(generation===epoch)$('demo-result').textContent=e.message;}
  finally{busy=false;$('save-demo').disabled=$('read-demo').disabled=false;}
}
$('save-demo').onclick=()=>demo(true);$('read-demo').onclick=()=>demo(false);
$('origin').textContent=location.origin;
$('request-persist').onclick=async()=>{try{$('persistent').textContent=await navigator.storage?.persist?.()?'Vom Browser zugesagt':'Nicht zugesagt / nicht verfügbar';}catch{$('persistent').textContent='Anfrage fehlgeschlagen';}};
async function verify(){
  const worker=navigator.serviceWorker?.controller;if(!worker){$('offline').textContent='Offline-Cache noch nicht aktiv';return;}
  try{const result=await new Promise((resolve,reject)=>{const c=new MessageChannel(),timer=setTimeout(()=>{c.port1.close();reject(Error());},3000);c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();resolve(e.data);};worker.postMessage('verify-shell',[c.port2]);});
    setStatus($('offline'),result.ok?'App-Shell offline bereit':'App-Ressourcen unvollständig',result.ok?'success':'error');
  }catch{setStatus($('offline'),'Offline-Status nicht verifiziert','warning');}
}
$('refresh-cache').onclick=verify;
(async()=>{try{hasVault=await exists();renderAuth();}catch(e){$('auth-button').disabled=true;setStatus($('vault-message'),e.message,'error');}
  if(!isSecureContext||!navigator.serviceWorker){$('offline').textContent='Sicherer HTTPS-Kontext erforderlich';return;}
  navigator.serviceWorker.addEventListener('controllerchange',verify);
  // An installed worker can verify its complete local cache without waiting
  // for a network-dependent registration/update on an offline reload.
  if(navigator.serviceWorker.controller){await verify();if(!navigator.onLine)return;}
  try{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;await verify();}catch{if(navigator.serviceWorker.controller)await verify();else setStatus($('offline'),'Offline-Installation fehlgeschlagen','error');}
})();
