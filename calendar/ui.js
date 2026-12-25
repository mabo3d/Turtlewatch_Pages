import {buildTrend} from './trend.js';
import {renderChart,pointDetails} from './chart.js';
import {calendarDay,readCalendar,periodDays,moveDate,weekNumber,unassignedCount} from './model.js';
import {getCalendarSettings,saveCalendarSettings,LAYERS,layersFor} from './settings.js';
import {localInput,MOOD_LABELS} from '../daily/contracts.js';
import {validDay} from '../treatment/contracts.js';
import {repositoryExists,createRepository,openRepository} from '../core/repository.js';
import {setStatus} from '../ui/components.js';
const $=k=>document.getElementById('cal-'+k),node=(tag,t)=>{const a=document.createElement(tag);if(t!==undefined)a.textContent=t;return a;};
const opt=(l,v)=>new Option(l,v),smile=['☹','🙁','😐','🙂','😊'];
const format=(d,options)=>new Intl.DateTimeFormat('de-DE',{timeZone:'UTC',...options}).format(new Date(d+'T00:00:00Z'));
function colour(id){let h=0;for(const c of id)h=(Math.imul(h,31)+c.charCodeAt(0))>>>0;return 'episode-c'+h%12;}
export function initCalendar(){
 let s=null,model=null,date='',view='month',epoch=0,busy=false,last=Date.now(),trigger=null,layers=layersFor(null),trendModel=null;
 const status=(msg,kind='neutral')=>setStatus($('status'),msg,kind),sid=()=>$('profile').value;
 const check=g=>{if(g!==epoch||!s)throw Error('Sitzung beendet');};
 const run=fn=>async()=>{if(busy)return;busy=true;const g=epoch;$('work').inert=true;try{await fn(g);}catch(e){if(g===epoch)status(e.message,'error');}finally{busy=false;$('work').inert=false;}};
 function clear(){model=null;trendModel=null;layers=layersFor(null);$('chart').replaceChildren();$('chart-status').textContent='';$('chart-card').hidden=true;date='';$('board').replaceChildren();$('legend').replaceChildren();$('day-list').replaceChildren();$('period').textContent='';$('notice').textContent='';$('date').value='';$('profile-work').hidden=true;if($('detail').open)$('detail').close();$('detail-body').replaceChildren();}
 function lock(){epoch++;s?.lock();s=null;clear();$('profile').replaceChildren();$('work').hidden=true;$('pass').value='';$('fiction').checked=false;status('Kalender gesperrt.');}
 function showDetail(entry,button){trigger=button;$('detail-body').replaceChildren(node('h3',entry.name),node('p',entry.category),...entry.details.map(x=>node('p',x)),node('p','Quell-ID: '+entry.id+' · Revision '+entry.revision));$('detail').showModal();}
 $('detail-close').onclick=()=>$('detail').close();$('detail').addEventListener('close',()=>{$('detail-body').replaceChildren();if(trigger?.isConnected)trigger.focus();trigger=null;});
 function chartOnly(keepScroll=false){
  if(!trendModel)return;const pos=$('chart').scrollLeft;
  for(const k of LAYERS)$('layer-'+k).setAttribute('aria-pressed',String(layers[k]));
  renderChart($('chart'),trendModel,layers,(p,button)=>{trigger=button;$('detail-body').replaceChildren(node('h3',p.date),...pointDetails(p,layers).map(t=>node('p',t)));$('detail').showModal();});
  const unavailable=['forecast','deviation','uncertainty'].filter(k=>layers[k]).map(k=>({forecast:'Erwartungsverlauf',deviation:'Abweichung',uncertainty:'Prognoseunsicherheit'}[k]));
  const n=trendModel.points.filter(x=>x.actual).length,t=trendModel.points.filter(x=>x.trend).length;
  $('chart-status').textContent=(n+' bestätigte Tageswerte · '+t+' berechenbare Trendtage. '+(unavailable.length?unavailable.join(', ')+': Keine validierte Datengrundlage vorhanden.':''));
  if(keepScroll)$('chart').scrollLeft=pos;else $('chart').scrollLeft=Math.max(0,trendModel.days.indexOf(date)*28-$('chart').clientWidth/2);
 }
 function render(){
  if(!model)return;const today=localInput().date;$('chart-card').hidden=view!=='month';if(view==='month'){trendModel=buildTrend(model,date,today);chartOnly();}else{trendModel=null;$('chart').replaceChildren();$('chart-status').textContent='';}$('date').value=date;$('view').value=view;$('board').replaceChildren();$('legend').replaceChildren();$('day-list').replaceChildren();$('board').hidden=view==='day';$('day-list').hidden=view!=='day';
  $('period').textContent=view==='month'?format(date,{month:'long',year:'numeric'}):view==='week'?'KW '+weekNumber(date).week+' / '+weekNumber(date).year:format(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('notice').textContent='Nur aktuelle ausdrücklich bestätigte Tageswerte; D024: Smiley auf nächste Stufe gerundet, Dezimalwert unverändert. '+unassignedCount(model)+' bestätigte Labor-/Kontextangaben ohne Datumszuordnung.';
  if(view==='day'){
   const d=calendarDay(model,date,today);
   const groups=new Map();for(const e of d.entries){if(!groups.has(e.category))groups.set(e.category,[]);groups.get(e.category).push(e);}
   for(const [category,items] of groups){const group=node('article');group.className='card';group.append(node('h3',category));for(const e of items){if(!e.details.length){group.append(node('p',e.name));continue;}const det=node('details'),sum=node('summary',e.name),body=node('div');body.className='calendar-entry';body.append(...e.details.map(x=>node('p',x)));const button=node('button','Vollständige Details');button.dataset.helpRef='cal-entry-detail';button.onclick=()=>showDetail(e,button);body.append(button);det.append(sum,body);group.append(det);} $('day-list').append(group);}
   if(!groups.size)$('day-list').append(node('p','Keine bestätigten Daten für diesen Tag.'));return;
  }
  for(const label of ['Mo','Di','Mi','Do','Fr','Sa','So']){const a=node('span',label);a.className='calendar-weekday';$('board').append(a);}
  const episodes=new Map();
  for(const day of periodDays(date,view)){
   const d=calendarDay(model,day,today),button=node('button');button.dataset.helpRef='cal-day-cell';button.className='calendar-cell'+(day===date?' calendar-selected':'')+(view==='month'&&day.slice(0,7)!==date.slice(0,7)?' calendar-adjacent':'');button.dataset.date=day;
   button.append(node('span',day.slice(8)));const face=node('span',d.weightedMood?smile[d.weightedMood-1]:d.mood?smile[d.mood-1]:d.stale?'!':'–');face.className='calendar-face';button.append(face);if(d.weightedValue){const exact=node('span',d.weightedValue.replace('.',','));exact.className='calendar-value';button.append(exact);}const aria=[day,d.weightedValue?'Bestätigter Tageswert '+d.weightedValue.replace('.',',')+' · '+MOOD_LABELS[d.weightedMood-1]:d.mood?MOOD_LABELS[d.mood-1]:d.stale?'Tageswert veraltet':'Kein bestätigter Tageswert'];
   if(view==='week'){const marks=node('span');marks.className='calendar-marks';for(const ep of d.episodes){episodes.set(ep.id,ep);const mark=node('span');mark.className='calendar-mark '+colour(ep.id);mark.textContent=ep.id.slice(0,4);mark.title=ep.label;marks.append(mark);aria.push(ep.label);}button.append(marks);}
   button.setAttribute('aria-label',aria.join(', '));button.onclick=run(async g=>{date=day;view='day';await persist(g);render();});$('board').append(button);
  }
  if(view==='week')for(const ep of episodes.values()){const line=node('p'),mark=node('span',ep.id.slice(0,4));mark.className='calendar-mark '+colour(ep.id);line.append(mark,document.createTextNode(' '+ep.label));$('legend').append(line);}
 }
 async function persist(g){await saveCalendarSettings(s,sid(),date,view,layers);check(g);status('Ansicht lokal verschlüsselt gespeichert.','success');}
 async function select(g){clear();if(!sid())return;const current=await getCalendarSettings(s,sid());const data=await readCalendar(s,sid());check(g);model=data;layers=layersFor(current);date=current?.payload.date??localInput().date;view=current?.payload.view??'month';$('profile-work').hidden=false;render();}
 $('unlock').onclick=run(async g=>{if(!$('fiction').checked)throw Error('Fiktive Daten ausdrücklich bestätigen');const pass=$('pass').value;$('pass').value='';const next=await(await repositoryExists()?openRepository(pass):createRepository(pass));if(epoch!==g||document.hidden){next.lock();return;}s?.lock();s=next;const profiles=await s.profiles();check(g);$('profile').replaceChildren(opt('Profil wählen',''),...profiles.map(p=>opt(p.payload.label+' · '+p.id.slice(0,8),p.id)));$('work').hidden=false;status('Tresor geöffnet; Profil wählen.');});
 $('profile').onchange=run(select);
 $('profile-new').onclick=run(async g=>{const p=await s.commit({type:'createProfile',label:'Kalender-Testprofil'},await s.revision());check(g);$('profile').add(opt(p.payload.label+' · '+p.id.slice(0,8),p.id));$('profile').value=p.id;await select(g);});
 $('view').onchange=run(async g=>{view=$('view').value;await persist(g);render();});
 $('date').onchange=run(async g=>{if(!validDay($('date').value))throw Error('Gültiges Datum wählen');date=$('date').value;await persist(g);render();});
 for(const [key,n] of [['previous',-1],['next',1]])$(key).onclick=run(async g=>{date=moveDate(date,view,n);await persist(g);render();});
 $('today').onclick=run(async g=>{date=localInput().date;await persist(g);render();});
 $('refresh').onclick=run(async g=>{const data=await readCalendar(s,sid());check(g);model=data;render();status('Bestätigten Bestand aktualisiert.','success');});
 for(const k of LAYERS)$('layer-'+k).onclick=run(async g=>{const next={...layers,[k]:!layers[k]};await saveCalendarSettings(s,sid(),date,view,next);check(g);layers=next;chartOnly(true);status('Diagrammansicht lokal verschlüsselt gespeichert.','success');});
 $('lock').onclick=lock;addEventListener('hashchange',()=>{if(location.hash!=='#calendar')lock();});document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});for(const e of ['input','pointerdown','keydown'])document.addEventListener(e,()=>last=Date.now(),{passive:true});setInterval(()=>{if(s&&Date.now()-last>300000)lock();},1000);
}
