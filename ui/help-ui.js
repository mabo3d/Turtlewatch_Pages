import {HELP_DEFINITIONS,HELP_RELEASE} from './help-data.js';
const $=id=>document.getElementById(id);
const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
function availability(view,section){
 const controls=section.controls.map(id=>document.getElementById(id)).filter(e=>e&&view.contains(e));
 for(const ref of section.dynamic)controls.push(...view.querySelectorAll('[data-help-ref="'+ref+'"]'));
 return {total:controls.length,available:controls.filter(e=>!e.disabled&&e.getClientRects().length>0).length};
}
function activePreferences(view){
 if(view.dataset.preferencesLoaded!=='true')return 'Standardansicht / kein geladenes Profil.';
 if(view.id==='structured-lab')return 'Profilansicht: '+(view.dataset.reviewLayout==='stacked'?'immer untereinander':'automatisch nach Bildschirmformat')+'.';
 if(view.id==='archive-lab')return 'Profilansicht: Tabelle '+(view.dataset.tableDensity==='compact'?'kompakt':'Standard')+'; Historie '+(view.dataset.archiveHistory==='true'?'ausgeklappt':'eingeklappt')+', Originalquellen '+(view.dataset.archiveSources==='true'?'ausgeklappt':'eingeklappt')+', zusätzliche Quellen '+(view.dataset.archiveEvidence==='true'?'ausgeklappt':'eingeklappt')+'.';
 if(view.id==='settings')return view.dataset.preferencesStored==='true'?'Gesicherte Einstellungen des ausgewählten fiktiven Profils geladen.':'Standardansicht des gewählten Profils – noch nicht gespeichert.';
 return '';
}
export function initHelp(){
 const dialog=$('help'),text=$('help-text'),title=$('help-title');
 function clear(){text.replaceChildren();title.textContent='Hilfe';}
 function render(view,definition){
  clear();title.textContent='Hilfe · '+definition.title;
  text.append(node('p','App '+HELP_RELEASE+' · Funktion '+definition.functionVersion+' · Hilfe '+definition.helpVersion,'help-meta'));
  const preferences=activePreferences(view);if(preferences&&['archive-lab','structured-lab','settings'].includes(view.id))text.append(node('p',preferences,'help-meta'));
  for(const entry of definition.sections){
   const section=node('section');section.append(node('h3',entry.title),node('p',entry.text));
   const a=availability(view,entry);
   if(entry.controls.length||entry.dynamic.length)section.append(node('p',a.available+' / '+a.total+' aktuell vorhandene Bedienelemente verfügbar; weitere ggf. nach Entsperrung, Auswahl oder Prüfschritt.','help-meta'));
   text.append(section);
  }
  dialog.scrollTop=0;
 }
 for(const button of document.querySelectorAll('[data-help]'))button.addEventListener('click',()=>{
  const view=button.closest('.view'),definition=HELP_DEFINITIONS[button.dataset.help];
  if(!view||view.hidden||!definition||definition.id!==view.id)return;
  render(view,definition);if(!dialog.open)dialog.showModal();
 });
 function close(){if(dialog.open)dialog.close();clear();}
 dialog.addEventListener('close',clear);
 addEventListener('hashchange',close);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close();});
}
