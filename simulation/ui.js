import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {buildSimulation,saveSimulation,readSimulations,ENGINE_VERSION} from './store.js';
import {setStatus} from '../ui/components.js';
const $=id=>document.getElementById('sim-'+id);
const element=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function initSimulation(){
 let repository=null,epoch=0,busy=false,run=null,revision=null,records=[];
 const status=(text,kind='neutral')=>setStatus($('status'),text,kind);
 function clear(){run=null;records=[];$('result').replaceChildren();$('history').replaceChildren();$('input').value='';$('label').value='';$('confirm').checked=false;}
 function lock(){epoch++;repository?.lock();repository=null;clear();$('pass').value='';$('fiction').checked=false;$('profiles').replaceChildren();$('work').hidden=true;$('lock').hidden=true;}
 const check=e=>{if(epoch!==e||!repository)throw Error('Sitzung beendet');};
 const action=fn=>async()=>{
  if(busy)return;busy=true;const e=epoch;
  const controls=[...document.querySelectorAll('#sim-work button,#sim-work input,#sim-work select,#sim-work textarea')];controls.forEach(c=>c.disabled=true);
  try{await fn(e);}catch(error){if(epoch===e)status(error.message,'error');}
  finally{busy=false;controls.forEach(c=>c.disabled=false);}
 };
 async function refresh(e){
  const profiles=await repository.profiles();check(e);
  const selected=$('profiles').value;
  $('profiles').replaceChildren(...profiles.map(p=>new Option(p.payload.label,p.id)));
  if(profiles.some(p=>p.id===selected))$('profiles').value=selected;
  revision=await repository.revision();check(e);
  records=$('profiles').value?await readSimulations(repository,$('profiles').value):[];check(e);
  $('history').replaceChildren(new Option('Gespeicherten Lauf wählen',''),...records.map(r=>new Option(r.payload.label+' · '+r.payload.createdAt,r.id)));
 }
 function render(snapshot){
  const root=$('result');root.replaceChildren();
  root.append(element('h2',snapshot.label),element('p',snapshot.engineVersion+' · synthetische Simulation · Unsicherheit nicht quantifiziert'));
  root.append(element('p','Eingabe-Fingerabdruck: '+snapshot.inputHash));
  const labels={FT4:'fT4',FT3:'fT3',TSH:'TSH'};
  snapshot.result.channels.forEach((channel,index)=>{
   const points=snapshot.result.samples,values=points.map(p=>p.values[index]);
   const lo=Math.min(...values),hi=Math.max(...values),span=hi-lo||1,end=points.at(-1).hours;
   const section=element('article');section.className='card';
   section.append(element('h3',labels[channel]+' · '+snapshot.result.units[index]));
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.setAttribute('viewBox','0 0 640 160');svg.setAttribute('role','img');svg.setAttribute('aria-label',`${labels[channel]}: ${lo.toPrecision(5)} bis ${hi.toPrecision(5)}, 0 bis ${end} Stunden`);
   svg.style.width='100%';
   const line=document.createElementNS(svg.namespaceURI,'polyline');line.setAttribute('points',points.map(p=>`${20+600*p.hours/end},${135-110*(p.values[index]-lo)/span}`).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','cyan');line.setAttribute('stroke-width','2');svg.append(line);section.append(svg);
   section.append(element('p',`0–${end} h · Min. ${lo.toPrecision(5)} · Max. ${hi.toPrecision(5)} · Endwert ${values.at(-1).toPrecision(5)} · eigene Y-Skala`));
   root.append(section);
  });
  const table=element('table'),head=element('tr');['Stunden','fT4 (pmol/L)','fT3 (pmol/L)','TSH (mIU/L)'].forEach(t=>head.append(element('th',t)));table.append(head);
  for(const sample of snapshot.result.samples){const row=element('tr');[sample.hours,...sample.values].forEach(v=>row.append(element('td',Number(v.toPrecision(6)).toString())));table.append(row);}
  const details=element('details');details.append(element('summary','Wertetabelle und Berechnungsdaten'),element('p',`${snapshot.computedSamples} berechnete Stützstellen; Anzeige jeder ${snapshot.displayStride}. Stützstelle und Endpunkt.`),table,element('pre',JSON.stringify({input:snapshot.input,evaluations:snapshot.evaluations},null,2)));root.append(details);
 }
 $('unlock').onclick=action(async e=>{
  if(!$('fiction').checked)throw Error('Ausschließlich erfundene Daten bestätigen');
  const pass=$('pass').value;$('pass').value='';
  const next=await (await repositoryExists()?openRepository(pass):createRepository(pass));
  if(epoch!==e||document.hidden){next.lock();return;}repository=next;$('work').hidden=false;$('lock').hidden=false;await refresh(e);status('Synthetischer Simulationstresor geöffnet.');
 });
 $('lock').onclick=lock;
 $('profile-new').onclick=action(async e=>{await repository.commit({type:'createProfile',label:'SARAH Testprofil'},revision);check(e);await refresh(e);});
 $('profiles').onchange=action(async e=>{clear();await refresh(e);});
 $('input').oninput=$('label').oninput=()=>{run=null;$('confirm').checked=false;$('result').replaceChildren();};
 $('calculate').onclick=action(async e=>{
  run=null;$('result').replaceChildren();
  if(!$('profiles').value)throw Error('Fiktives Profil wählen');
  const input=JSON.parse($('input').value);
  const next=await buildSimulation(input,$('label').value);check(e);
  revision=await repository.revision();check(e);run=next;render(run);status('Simulation berechnet; noch nicht gespeichert.');
 });
 $('save').onclick=action(async e=>{
  if(!run||!$('confirm').checked)throw Error('Berechneten Lauf ausdrücklich bestätigen');
  await saveSimulation(repository,$('profiles').value,run,revision);check(e);await refresh(e);$('confirm').checked=false;status('Unveränderlicher Lauf verschlüsselt gespeichert.');
 });
 $('load').onclick=action(async e=>{
  const selected=records.find(r=>r.id===$('history').value);if(!selected)throw Error('Gespeicherten Lauf wählen');
  check(e);run=null;render(selected.payload);
  $('input').value=JSON.stringify(selected.payload.input,null,2);$('label').value=selected.payload.label;
  status(selected.payload.engineVersion===ENGINE_VERSION?'Gespeichertes Ergebnis geladen. Erneute Berechnung erzeugt einen neuen Lauf.':'Historische Engine-Version: gespeicherte Werte angezeigt.');
 });
 addEventListener('hashchange',()=>{if(location.hash!=='#simulation')lock();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});
}
