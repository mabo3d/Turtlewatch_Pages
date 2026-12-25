import {comparableUnit,exactDay} from './trends.js';
// A visual projection only: no new reference, trend or clinical calculation.
export const statuses={BELOW_REFERENCE:'Unter Laborreferenz',ABOVE_REFERENCE:'Über Laborreferenz',WITHIN_REFERENCE:'Innerhalb Laborreferenz',INDETERMINATE:'Nicht eindeutig bestimmbar',UNKNOWN:'Nicht bewertbar',MISSING:'Wert fehlt',CONFLICT:'Konflikt',COMPARABLE:'Vergleichbar',NOT_COMPARABLE:'Nicht vergleichbar',SINGLE_OBSERVATION:'Einzelmessung'};
export const flags={LOW:'Niedrig (Labor)',HIGH:'Hoch (Labor)',NONE:'Keine Kennzeichnung',UNKNOWN:'Unbekannt'};
export function selectAnalysis(result,parameter){
 const facts=result.facts.filter(f=>!parameter||f.analyteId===parameter),ids=new Set(facts.map(f=>f.factId));
 const trends=result.trends.filter(t=>!parameter||t.analyteId===parameter);
 const groups=new Map();
 for(const f of facts){
  const u=comparableUnit(f),day=exactDay(f);
  if(!f.identityVerified||f.conflict||!u||!day||f.comparator!=='EQ'||!Number.isFinite(f.value))continue;
  const key=JSON.stringify([f.analyteId,u.unit]);if(!groups.has(key))groups.set(key,{parameter:f.analyteId,unit:u.unit,points:[],segments:[]});
  groups.get(key).points.push({id:f.factId,day,value:f.value,reference:f.referenceVerified&&['BELOW_REFERENCE','ABOVE_REFERENCE','WITHIN_REFERENCE','INDETERMINATE'].includes(f.status)?f.reference:null});
 }
 for(const g of groups.values()){const keys=new Set(g.points.map(p=>p.id));g.segments=trends.filter(t=>t.status==='COMPARABLE'&&keys.has(t.from)&&keys.has(t.to)).map(t=>[t.from,t.to]);}
 return {facts,trends,groups:[...groups.values()],associations:result.treatmentAssociations.filter(a=>a.factIds.some(id=>ids.has(id)))};
}
