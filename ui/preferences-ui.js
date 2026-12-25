import {DEFAULT_PREFERENCES,readPreferences,savePreferences} from '../core/view-settings.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {setStatus} from './components.js';
const $=id=>document.getElementById(id);
const keys=Object.keys(DEFAULT_PREFERENCES);
export function clearViewPreferences(view){
 delete view.dataset.preferencesStored;delete view.dataset.preferencesLoaded;delete view.dataset.tableDensity;delete view.dataset.reviewLayout;
 delete view.dataset.archiveHistory;delete view.dataset.archiveSources;delete view.dataset.archiveEvidence;
}
export function applyViewPreferences(view,p){
 clearViewPreferences(view);view.dataset.preferencesLoaded='true';
 for(const key of keys)view.dataset[key]=String(p[key]);
}
export function initPreferences(){
 const get=k=>$('pref-'+k),view=$('settings');let session=null,record=null,repoRevision=null,busy=false,epoch=0,lastActivity=Date.now();
 const status=(t,state='neutral')=>setStatus(get('status'),t,state);
 function fill(p){for(const k of keys){const x=get(k);if(x.type==='checkbox')x.checked=p[k];else x.value=p[k];}}
 function values(){return Object.fromEntries(keys.map(k=>[k,get(k).type==='checkbox'?get(k).checked:get(k).value]));}
 function clear(){record=null;repoRevision=null;get('fields').hidden=true;fill(DEFAULT_PREFERENCES);clearViewPreferences(view);get('revision').textContent='';}
 function lock(){epoch++;session?.lock();session=null;clear();get('pass').value='';get('fiction').checked=false;get('profile').replaceChildren();get('work').hidden=true;status('Einstellungen gesperrt.');}
 const check=g=>{if(g!==epoch||!session)throw Error('Sitzung beendet');};
 function run(fn){return async()=>{if(busy)return;busy=true;const g=epoch,controls=[get('unlock'),get('fiction'),get('pass'),...get('work').querySelectorAll('input,select,button')];const old=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);try{await fn(g);}catch(e){if(g===epoch)status(e.message,'error');}finally{busy=false;controls.forEach((x,i)=>x.disabled=old[i]);}};}
 async function load(g){clear();const id=get('profile').value;if(!id)return;const rev=await session.revision(),p=await readPreferences(session,id);check(g);if(await session.revision()!==rev)throw Error('Bestand geändert; Profil erneut öffnen');check(g);record=p.record;repoRevision=rev;fill(p.preferences);applyViewPreferences(view,p.preferences);view.dataset.preferencesStored=String(!!record);get('revision').textContent=record?'Gesicherte Einstellungen · Revision '+record.revision:'Standardansicht – noch nicht gespeichert';get('fields').hidden=false;status('Ansichtseinstellungen geladen.');}
 get('unlock').onclick=run(async g=>{
  if(!get('fiction').checked)throw Error('Fiktive Daten ausdrücklich bestätigen');const pass=get('pass').value;get('pass').value='';
  const next=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(g!==epoch||document.hidden){next.lock();return;}
  session?.lock();session=next;const profiles=await session.profiles();check(g);clear();get('profile').replaceChildren(new Option('Profil wählen',''),...profiles.map(p=>new Option(p.payload.label+' · '+p.id.slice(0,8),p.id)));get('work').hidden=false;status('Repository geöffnet; Profil wählen.');
 });
 get('lock').onclick=lock;
 get('profile').onchange=run(load);
 get('profile-new').onclick=run(async g=>{check(g);const p=await session.commit({type:'createProfile',label:'Einstellungs-Testprofil'},await session.revision());check(g);get('profile').add(new Option(p.payload.label+' · '+p.id.slice(0,8),p.id));get('profile').value=p.id;await load(g);});
 get('save').onclick=run(async g=>{check(g);if(repoRevision===null||!get('profile').value)throw Error('Profil erneut öffnen');const r=await savePreferences(session,get('profile').value,values(),repoRevision,record);check(g);await load(g);status('Ansichtseinstellungen lokal verschlüsselt gespeichert · Revision '+r.revision,'success');});
 get('defaults').onclick=()=>{fill(DEFAULT_PREFERENCES);status('Standardwerte im Formular – erst Speichern übernimmt.');};
 addEventListener('hashchange',()=>{if(location.hash!=='#settings')lock();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});
 for(const e of ['input','pointerdown','keydown'])document.addEventListener(e,()=>lastActivity=Date.now(),{passive:true});
 setInterval(()=>{if(session&&Date.now()-lastActivity>300000)lock();},1000);
}
