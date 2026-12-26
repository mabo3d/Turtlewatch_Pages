import {repositoryExists,createRepository} from './core/repository.js';
import {saveProduct,saveTabletConfig,saveInterval} from './treatment/store.js';
import {setStatus} from './ui/components.js';

const $=id=>document.getElementById(id);
const today=()=>new Date().toISOString().slice(0,10);
const number=(id,label)=>{const v=Number($(id).value.replace(',','.'));if(!Number.isFinite(v)||v<=0)throw Error(label+' muss größer als 0 sein.');return v;};
const daysInMonth=date=>new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0)).getUTCDate();
function readInput(){
  const pass=$('ob-pass').value,pass2=$('ob-pass2').value;
  if(pass.length<12)throw Error('Das lokale Passwort benötigt mindestens 12 Zeichen.');
  if(pass!==pass2)throw Error('Die Passwörter stimmen nicht überein.');
  const start=$('ob-start').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(start))throw Error('Ein gültiges Startdatum auswählen.');
  const strength=number('ob-strength','Die Wirkstärke'),count=number('ob-count','Die Tablettenanzahl'),divisor=number('ob-divisor','Der Teilungsnenner');
  if(!Number.isInteger(divisor)||divisor<1||divisor>16)throw Error('Der Teilungsnenner muss eine ganze Zahl zwischen 1 und 16 sein.');
  return {pass,name:$('ob-name').value.trim(),substance:$('ob-substance').value.trim(),unit:$('ob-unit').value,strength,count,divisor,start};
}
function renderResult(){
  const p=readInput(),weekly=p.strength*p.count,daily=weekly/7,monthly=daily*daysInMonth(p.start),body=$('ob-result-body');
  body.replaceChildren(...[
    ['Woche (Mo–So)',`${weekly.toFixed(2)} ${p.unit}`],
    ['Durchschnitt pro Tag',`${daily.toFixed(2)} ${p.unit}`],
    [`Kalendermonat ab ${p.start}`,`${monthly.toFixed(2)} ${p.unit} · ${daysInMonth(p.start)} Tage`],
    ['Tablettenanteil',`${(1/p.divisor).toFixed(4)} Tablette je Einnahme`]
  ].map(([label,value])=>{const row=document.createElement('div');row.className='onboarding-metric';const a=document.createElement('span');a.textContent=label;const b=document.createElement('strong');b.textContent=value;row.append(a,b);return row;}));
  $('ob-result').hidden=false;
  return p;
}
export function initOnboarding(){
  if(!$('onboarding-form'))return;
  $('ob-start').value=today();
  $('ob-preview').onclick=()=>{try{renderResult();setStatus($('ob-status'),'Berechnung aktualisiert.','success');}catch(e){setStatus($('ob-status'),e.message,'error');}};
  $('onboarding-form').onsubmit=async e=>{
    e.preventDefault();
    try{
      const p=renderResult();
      if(await repositoryExists()){setStatus($('ob-status'),'Ein verschlüsselter Datentresor existiert bereits. Öffne die Therapieansicht, um ihn zu verwenden.','warning');location.hash='#treatment';return;}
      $('ob-save').disabled=true;
      const s=await createRepository(p.pass),profile=await s.commit({type:'createProfile',label:'Erststart'},0);let rev=await s.revision();
      const product=await saveProduct(s,profile.id,{category:'medication',name:p.name,substance:p.substance,form:'Tablette',notes:'Erfasst über den vereinfachten Erststart.'},rev,null,'BESTÄTIGEN');rev=await s.revision();
      await saveTabletConfig(s,profile.id,{productId:product.id,effectiveFrom:p.start,strength:String(p.strength),unit:p.unit,divisors:[1,p.divisor].filter((x,i,a)=>a.indexOf(x)===i),source:'Benutzereingabe im Erststart',sourceVersion:'Turtlewatch Erststart',verifiedOn:p.start},await s.revision(),null,'BESTÄTIGEN');rev=await s.revision();
      await saveInterval(s,profile.id,{productId:product.id,startEarliest:p.start,startLatest:p.start,endEarliest:null,endLatest:null,dosePerIntake:String(p.strength),unit:p.unit,intakesPerWeek:Math.round(p.count),schedule:`${p.count} Einnahmen pro Woche`,notes:'Erststart: rechnerische Dokumentation der angegebenen Einnahme.',cycle:null},rev,null,'BESTÄTIGEN');
      s.lock();localStorage.setItem('turtlewatch-onboarding-complete','1');setStatus($('ob-status'),'Einrichtung gespeichert. Die Grundrechnung ist bereit.','success');setTimeout(()=>{location.hash='#dashboard';},350);
    }catch(e){setStatus($('ob-status'),e.message,'error');}
    finally{$('ob-save').disabled=false;}
  };
  (async()=>{try{if(!(await repositoryExists())&&!localStorage.getItem('turtlewatch-onboarding-complete')&&!location.hash.slice(1))location.hash='#onboarding';}catch{}})();
}
