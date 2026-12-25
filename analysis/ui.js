import {openRepository} from '../core/repository.js';
import {analyzeRepository,analysisIsCurrent} from './adapter.js';
import {localInput} from '../daily/contracts.js';
import {validDay} from '../treatment/contracts.js';
import {setStatus} from '../ui/components.js';
import {lookupDefinition} from '../lab/catalog.js';
import {selectAnalysis,statuses,flags} from './view-model.js';
const $=id=>document.getElementById('an-'+id),node=(tag,t)=>{const a=document.createElement(tag);if(t!==undefined)a.textContent=t;return a;};
const fmt=v=>v===null||v===undefined||v===''?'Nicht dokumentiert':String(v);
const ref=r=>r?fmt(r.id)+' @ '+fmt(r.revision):'Nicht dokumentiert';
const name=id=>lookupDefinition(id)?.displayName??id;
const status=v=>statuses[v]??v;
const nfmt=v=>Number.isFinite(v)?new Intl.NumberFormat('de-DE',{maximumSignificantDigits:10}).format(v):'Nicht berechenbar';
const line=(parent,label,v)=>parent.append(node('p',label+': '+fmt(v)));
const empty=(parent,t)=>parent.append(node('p',t));
const details=(parent,title,lines)=>{const a=node('details');a.append(node('summary',title));a.addEventListener('toggle',()=>{if(a.open&&a.children.length===1)a.append(...lines.map(t=>node('p',t)));});parent.append(a);};
const bound=r=>r?(r.lower===null?'−∞':(r.lowerInclusive?'[':'(')+fmt(r.lower))+' bis '+(r.upper===null?'+∞':fmt(r.upper)+(r.upperInclusive?']':')')):'Nicht dokumentiert';
const json=v=>JSON.stringify(v);
function chart(parent,g,open){
 const section=node('article');section.append(node('h3',name(g.parameter)+' · '+g.unit));
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const shape=(tag,attrs,t)=>{const e=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(t!==undefined)e.textContent=t;return e;};
 svg.setAttribute('viewBox','0 0 620 230');svg.setAttribute('role','group');svg.setAttribute('aria-label','Messpunktdiagramm '+g.parameter);svg.classList.add('analysis-chart');
 const days=g.points.map(p=>Date.parse(p.day+'T00:00:00Z')),lo=Math.min(...days),hi=Math.max(...days);
 const values=g.points.flatMap(p=>[p.value,p.reference?.lower,p.reference?.upper].filter(Number.isFinite));
 const min=Math.min(...values),max=Math.max(...values),scale=Math.max(Math.abs(min),Math.abs(max),1),span=max/scale-min/scale;
 const x=p=>lo===hi?320:70+510*(Date.parse(p.day+'T00:00:00Z')-lo)/(hi-lo);
 const y=v=>span===0?108:190-155*(v/scale-min/scale)/span;
 svg.append(shape('path',{d:'M70 25V190H580',class:'analysis-axis'}));
 for(const tick of [min,max].filter((v,i,a)=>a.indexOf(v)===i))svg.append(shape('text',{x:65,y:y(tick)+4,'text-anchor':'end',class:'chart-label'},nfmt(tick)));
 svg.append(shape('text',{x:70,y:215,class:'chart-label'},new Date(lo).toISOString().slice(0,10)),shape('text',{x:580,y:215,'text-anchor':'end',class:'chart-label'},lo===hi?'':new Date(hi).toISOString().slice(0,10)));
 const byId=new Map(g.points.map(p=>[p.id,p]));
 for(const [a,b] of g.segments){const p=byId.get(a),q=byId.get(b);svg.append(shape('line',{x1:x(p),y1:y(p.value),x2:x(q),y2:y(q.value),class:'analysis-line'}));}
 for(const p of g.points){
  // Separate per-point bounds; no interpolated reference band.
  for(const [v,inclusive] of [[p.reference?.lower,p.reference?.lowerInclusive],[p.reference?.upper,p.reference?.upperInclusive]])if(Number.isFinite(v))svg.append(shape('line',{x1:x(p)-7,x2:x(p)+7,y1:y(v),y2:y(v),class:'analysis-ref'+(inclusive?'':' open-bound')}));
  const point=shape('g',{tabindex:0,role:'button','aria-label':p.day+' '+nfmt(p.value)+' '+g.unit,class:'chart-point'});
  point.dataset.helpRef='an-chart-point';
  point.append(shape('circle',{cx:x(p),cy:y(p.value),r:22,class:'chart-hit'}),shape('circle',{cx:x(p),cy:y(p.value),r:5,class:'analysis-dot'}));
  point.addEventListener('click',()=>open(p.id,point));point.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(p.id,point);}});svg.append(point);
 }
 section.append(svg,node('p','Striche am Messpunkt: dokumentierte Referenzgrenzen (gestrichelt = offen). Überlagerte Punkte sind einzeln in der Messwertliste zugänglich.'));parent.append(section);
}
export function initAnalysis(){
 let session=null,snapshot=null,epoch=0,last=Date.now(),busy=false,checking=false,trigger=null;
 const msg=(t,k='neutral')=>setStatus($('status'),t,k);
 const sid=()=>$('profile').value;
 const clear=()=>{snapshot=null;$('result').hidden=true;for(const k of ['summary','chart','trends','facts','derived','context','plans','quality','rules','parameter','detail-body','meta'])$(k).replaceChildren();if($('detail').open)$('detail').close();trigger=null;};
 const lock=()=>{epoch++;session?.lock();session=null;clear();$('work').hidden=true;$('profile').replaceChildren();$('date').value='';$('pass').value='';$('fiction').checked=false;msg('Laboranalyse gesperrt.');};
 const invalidate=()=>{epoch++;clear();msg('Bestand oder Auswahl geändert. Analyse erneut berechnen.','warning');};
 async function current(){const s=session,r=snapshot,g=epoch;if(!s||!r)return false;const ok=await analysisIsCurrent(s,r,sid());if(g!==epoch||s!==session||r!==snapshot)return false;if(!ok)invalidate();return ok;}
 async function show(id,button){if(!await current())return;const f=snapshot.result.facts.find(x=>x.factId===id);if(!f)return;const d=$('detail-body');d.replaceChildren();trigger=button;
  line(d,'Parameter',f.rawLabel+' · '+f.analyteId);line(d,'Original',f.rawValue+' '+f.rawUnit);line(d,'Entnahme',f.collectedAt);line(d,'Zeitgenauigkeit',f.datePrecision);line(d,'Probe',f.sampleId);line(d,'Labor',f.labName);line(d,'Methode',f.method);line(d,'Material',f.sampleType);line(d,'Einheitenstatus',f.unitStatus);line(d,'Referenz',bound(f.reference));line(d,'Referenz geprüft',f.referenceVerified?'Ja':'Nein');line(d,'Referenzquelle',f.reference?.source);line(d,'Referenzstatus',status(f.status));line(d,'Laborflag',flags[f.labFlag]);line(d,'Messwertrevision',f.factId);
  for(const r of f.observationSources)line(d,'Messwertquelle',ref(r));for(const r of f.sourceRefs)line(d,'Originalbeleg',json(r));for(const r of f.rawVariants)line(d,'Originalvariante',json(r));for(const q of snapshot.result.dataQuality.filter(q=>q.scope===id))line(d,'Qualität',q.code);
  $('detail').showModal();
 }
 $('detail-close').onclick=()=>$('detail').close();$('detail').addEventListener('close',()=>{$('detail-body').replaceChildren();if(trigger?.isConnected)trigger.focus();trigger=null;});
 function render(){
  const r=snapshot.result,p=$('parameter').value,proj=selectAnalysis(r,p);
  for(const k of ['summary','chart','trends','facts','derived','context','plans','quality','rules'])$(k).replaceChildren();
  $('meta').textContent='Stichtag '+r.asOfDate+' · Repository-Revision '+snapshot.repositoryRevision+' · Core '+r.coreVersion+' · Vertrag '+r.schemaVersion+' · Regelset '+r.ruleSetVersion;
  if(r.errors.length){for(const e of r.errors)line($('summary'),'Analyse blockiert',e.code);return;}
  line($('summary'),'Messwerte (Auswahl / gesamt)',proj.facts.length+' / '+r.facts.length);line($('summary'),'Vergleichbare Übergänge',proj.trends.filter(t=>t.status==='COMPARABLE').length);line($('summary'),'Qualitätshinweise gesamt',r.dataQuality.length);
  if(!proj.groups.length)empty($('chart'),'Keine geeigneten numerischen Messpunkte. Originalwerte bleiben unten sichtbar.');
  for(const group of proj.groups)chart($('chart'),group,show);
  for(const t of proj.trends)details($('trends'),status(t.status)+' · '+t.analyteId,[t.from?('Quellmessungen: '+t.from+' → '+t.to):('Quelle: '+t.factIds?.join(', ')),...(t.from?['Tage: '+fmt(t.days),'Differenz: '+nfmt(t.delta)+' '+fmt(t.unit),'Prozentänderung: '+nfmt(t.percent)+(t.percent===null?'':' %')]:[]),'Gründe: '+(t.reasons?.join(', ')||'Keine'),'Einheitenregel: '+(t.conversionRules?.join(', ')||'Keine')]);
  if(!proj.facts.length)empty($('facts'),'Keine bestätigten Messwerte zum gewählten Stichtag / Parameter.');
  for(const f of proj.facts){const a=node('article');a.className='analysis-fact';a.append(node('h3',f.rawLabel+' · '+fmt(f.collectedAt)),node('p',f.rawValue+' '+f.rawUnit),node('p','Referenzstatus: '+status(f.status)+' · Laborflag: '+flags[f.labFlag]),node('p','Referenz: '+bound(f.reference)+(f.referenceVerified?'':' (nicht bestätigt)')+' · Einheit: '+f.unitStatus));const b=node('button','Messwertdetails');b.dataset.helpRef='an-fact-detail';b.onclick=()=>show(f.factId,b);a.append(b);$('facts').append(a);}
  for(const d of r.derived.filter(d=>!p||d.factIds.some(id=>proj.facts.some(f=>f.factId===id))))details($('derived'),d.parameter+' · '+nfmt(d.value)+' '+d.unit,['Berechnet, kein Laborwert','Formel: '+d.formula,'Quellen: '+d.factIds.join(', '),'Keine Referenzbewertung']);if(!$('derived').children.length)empty($('derived'),'Keine geeignete Berechnung.');
  for(const a of proj.associations){const lines=['Messquellen: '+a.factIds.join(', '),'Zeitlicher Bezug, keine Kausalität. '+(a.confounded?'Konkurrierende Änderungen vorhanden.':'')];for(const x of a.plans.filter(x=>x.certainty!=='outside'))lines.push('Plan · '+fmt(x.productId)+' · '+x.certainty+' · '+ref(x.source));for(const x of a.reportedIntakes)lines.push('Berichtete Einnahme · '+fmt(x.productId)+' · '+x.state+' · '+fmt(x.amount)+' '+x.unit+' · '+json(x.at)+' · '+ref(x.source));for(const x of a.intakeRelations)lines.push('Zeitrelation · '+x.factId+' · '+x.relation+' · '+ref(x.source));for(const x of a.changes)lines.push('Planänderung · '+x.event+' · '+fmt(x.earliest)+' bis '+fmt(x.latest)+' · '+x.certainty+' · '+ref(x.source));for(const x of a.context)lines.push('Kontext · '+x.category+' · '+x.label+' · '+fmt(x.value)+' '+x.unit+' · '+x.certainty+' · '+ref(x.source));details($('context'),a.date+' · '+a.factIds.length+' Messquelle(n)',lines);}
  if(!$('context').children.length)empty($('context'),'Kein exakt datierter Messwertbezug.');
  for(const x of r.treatmentTimeline)details($('plans'),fmt(x.product??x.productId),['Geplant (nicht tatsächliche Einnahme)','Beginn: '+fmt(x.startEarliest)+' bis '+fmt(x.startLatest),'Ende: '+fmt(x.endEarliest)+' bis '+fmt(x.endLatest)+' · '+x.endStatus,'Wochenmenge: '+(x.weekly?nfmt(x.weekly.amount)+' '+x.weekly.unit+' · '+x.weekly.basis:'Nicht berechenbar'),'Durchschnitt pro Tag (Plan): '+(x.weekly?nfmt(x.weekly.averagePerDay)+' '+x.weekly.unit:'Nicht berechenbar'),'Quelle: '+ref(x.source)]);
  for(const x of r.doseChanges)details($('plans'),'Planänderungsrechnung · '+x.date,['Von '+ref(x.from)+' zu '+ref(x.to),'Tagesdurchschnitt: '+nfmt(x.oldAverage)+' → '+nfmt(x.newAverage)+' '+x.unit,'Differenz '+nfmt(x.delta)+' · Prozent '+nfmt(x.percent)]);
  if(!$('plans').children.length)empty($('plans'),'Keine dokumentierten Pläne.');
  for(const q of r.dataQuality)line($('quality'),q.code,q.scope);if(!r.dataQuality.length)empty($('quality'),'Keine technischen Qualitätshinweise vom Core; keine medizinische Freigabe.');
  line($('rules'),'Technische Grundlagen','Referenzmengenvergleich; Differenz/Prozent mit gesicherter Vergleichbarkeit; dokumentierte Wochenmenge; Zeitrelation ohne Ursache.');line($('rules'),'Klinische Regeln','Gesperrt – nicht validiert; keine Ausführung.');for(const rule of r.blockedRules)line($('rules'),rule.ruleId,rule.status+' · '+rule.version+' · Quellen-IDs '+(rule.sourceIds.join(', ')||'Keine'));
 }
 $('unlock').onclick=async()=>{if(busy||session)return;if(!$('fiction').checked){msg('Bitte ausschließlich fiktive Daten bestätigen.','warning');return;}const pass=$('pass').value;$('pass').value='';const g=++epoch;busy=true;$('unlock').disabled=true;try{const next=await openRepository(pass);if(g!==epoch||document.hidden||location.hash!=='#analysis'){next.lock();return;}session=next;const profiles=await session.profiles();if(g!==epoch)return;$('profile').replaceChildren(new Option('Profil wählen',''),...profiles.map(p=>new Option(p.payload.label,p.id)));$('date').value=localInput().date;$('work').hidden=false;last=Date.now();msg(profiles.length?'Profil und Stichtag wählen.':'Kein fiktives Profil vorhanden. Unter Laborwerte anlegen.');}catch{if(g===epoch){lock();msg('Repository konnte nicht geöffnet werden. Vorhandenen Testtresor und Passphrase prüfen.','error');}}finally{busy=false;$('unlock').disabled=false;}};
 $('run').onclick=async()=>{if(!session||busy)return;clear();const s=session,g=++epoch,profile=sid(),date=$('date').value;if(!profile||!validDay(date)||date>localInput().date){msg('Profil und gültigen, nicht zukünftigen Stichtag wählen.','warning');return;}busy=true;$('run').disabled=true;msg('Analyse läuft …');try{const result=await analyzeRepository(s,profile,date);if(g!==epoch||s!==session||profile!==sid()||date!==$('date').value)return;if(!await analysisIsCurrent(s,result,profile)){invalidate();return;}if(g!==epoch)return;snapshot=result;$('parameter').replaceChildren(new Option('Alle Parameter',''),...Array.from(new Set(result.result.facts.map(f=>f.analyteId))).sort().map(id=>new Option(name(id),id)));$('result').hidden=false;render();msg(result.result.errors.length?'Analyse blockiert.':'Technischer Analysebestand geladen.',result.result.errors.length?'warning':'success');}catch{if(g===epoch){clear();msg('Analyse fehlgeschlagen oder Bestand geändert. Erneut berechnen.','error');}}finally{busy=false;$('run').disabled=false;}};
 $('parameter').onchange=async()=>{if(await current())render();};$('profile').onchange=invalidate;$('date').onchange=invalidate;$('lock').onclick=lock;
 addEventListener('hashchange',()=>{if(location.hash!=='#analysis')lock();});document.addEventListener('visibilitychange',()=>{if(document.hidden)lock();});addEventListener('pagehide',lock);
 for(const e of ['pointerdown','keydown','input'])document.addEventListener(e,()=>last=Date.now(),{passive:true});
 setInterval(async()=>{if(!session)return;if(Date.now()-last>300000){lock();return;}if(snapshot&&!checking){checking=true;try{await current();}finally{checking=false;}}},1000);
}
