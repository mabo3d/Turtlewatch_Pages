import {validDay} from '../treatment/contracts.js';
import {delta} from './trends.js';
// Explicit documented bounds; unknown end never means ongoing unless explicitly stated.
const days=(a,b)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000;
const ref=x=>({id:x.id,revision:x.revision});
export function matchInterval(p,day){
 if(!validDay(day))return 'unknown';
 if(p.startEarliest!==null&&day<p.startEarliest||p.endLatest!==null&&day>=p.endLatest)return 'outside';
 if(p.startLatest!==null&&day>=p.startLatest&&(p.endStatus==='ongoing'||p.endEarliest!==null&&day<p.endEarliest))return 'certain';
 return 'possible';
}
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
export function weeklyPlan(p){
 const c=p.cycle;
 if(c){
  if(c.days!==7||!Array.isArray(c.slots)||new Set(c.slots.map(s=>s.day+'|'+s.time)).size!==c.slots.length||c.slots.some(s=>!numeric(s.amount)||!s.unit||s.unit!==p.unit)||p.intakesPerWeek!==null&&p.intakesPerWeek!==c.slots.length)return null;
  const amount=c.slots.reduce((a,s)=>a+s.amount,0);return Number.isFinite(amount)?{amount,averagePerDay:amount/7,unit:p.unit,basis:'documented-seven-day-cycle',kind:'planned'}:null;
 }
 if(!numeric(p.dosePerIntake)||!Number.isInteger(p.intakesPerWeek)||p.intakesPerWeek<0||!p.unit)return null;
 const amount=p.dosePerIntake*p.intakesPerWeek;
 return Number.isFinite(amount)?{amount,averagePerDay:amount/7,unit:p.unit,basis:'documented-fixed-dose-frequency',kind:'planned'}:null;
}
export function timeline(treatments,contextEvents,facts,asOfDate){
 const plans=treatments.filter(x=>x.kind==='plan'&&x.status==='planned'&&(x.startEarliest===null||x.startEarliest<=asOfDate));
 const intakes=treatments.filter(x=>x.kind==='intake'&&x.status==='confirmed'&&x.at.date<=asOfDate);
 const planRows=plans.map(p=>({source:ref(p),productId:p.productId,productSource:p.productSource??null,product:p.product??null,startEarliest:p.startEarliest,startLatest:p.startLatest,endEarliest:p.endEarliest,endLatest:p.endLatest,endStatus:p.endStatus,weekly:weeklyPlan(p),kind:'planned'}));
 const changes=plans.flatMap(p=>[{source:ref(p),productId:p.productId,event:'start',earliest:p.startEarliest,latest:p.startLatest,predecessorId:p.predecessorId??null,weekly:weeklyPlan(p)},...(p.endStatus==='bounded'?[{source:ref(p),productId:p.productId,event:'end',earliest:p.endEarliest,latest:p.endLatest}]:[])]);
 const doseChanges=[];
 for(const p of plans){const old=plans.find(x=>x.id===p.predecessorId),a=old&&weeklyPlan(old),b=weeklyPlan(p);
  if(old&&old.productId===p.productId&&p.startEarliest!==null&&p.startEarliest===p.startLatest&&old.endEarliest===p.startEarliest&&old.endLatest===p.startEarliest&&a&&b&&a.unit===b.unit)doseChanges.push({from:ref(old),to:ref(p),date:p.startEarliest,unit:a.unit,oldAverage:a.averagePerDay,newAverage:b.averagePerDay,...delta(a.averagePerDay,b.averagePerDay),kind:'planned'});
 }
 const associations=[],quality=[];
 for(const p of plans){if(p.startEarliest===null||p.endStatus==='unknown')quality.push({code:'INTERVAL_BOUNDARY_UNKNOWN',scope:p.id});if(!weeklyPlan(p))quality.push({code:'WEEKLY_PLAN_UNAVAILABLE',scope:p.id});}
 const dates=[...new Set(facts.filter(f=>['exact-day','exact-time'].includes(f.datePrecision)&&f.collectedAt).map(f=>f.collectedAt.slice(0,10)))].sort();
 for(const [i,day] of dates.entries()){
  const previous=dates[i-1]??null;
  const matching=plans.map(p=>({source:ref(p),productId:p.productId,certainty:matchInterval(p,day),weekly:weeklyPlan(p)}));
  const events=changes.filter(c=>(c.earliest===null||c.earliest<=day)&&(!previous||c.latest===null||c.latest>=previous)).map(c=>({...c,latest:c.latest&&c.latest<=asOfDate?c.latest:null,certainty:c.earliest!==null&&c.latest!==null&&c.earliest===c.latest?'documented':'possible',daysSinceEarliest:c.earliest!==null&&c.earliest<=day?days(c.earliest,day):null,daysSinceLatest:c.latest!==null&&c.latest<=day?days(c.latest,day):null}));
  const overlapping=matching.filter(x=>x.certainty!=='outside'),confounded=new Set(events.map(c=>c.productId)).size>1||overlapping.some(a=>overlapping.some(b=>a.source.id!==b.source.id&&a.productId===b.productId));
  const actual=intakes.filter(x=>x.at.date===day).map(x=>({source:ref(x),productId:x.productId,at:x.at,state:x.state,amount:x.amount,unit:x.unit,kind:'reported'}));
  const occurrences=facts.filter(f=>['exact-day','exact-time'].includes(f.datePrecision)&&f.collectedAt?.slice(0,10)===day);
  const instant=x=>Date.parse(x.at.date+'T'+x.at.time+':00Z')-x.at.offsetMinutes*60000;
  const intakeRelations=occurrences.flatMap(f=>{
   const measurement=f.datePrecision==='exact-time'&&/(Z|[+-]\d{2}:\d{2})$/.test(f.collectedAt)?Date.parse(f.collectedAt):NaN;
   if(!Number.isFinite(measurement))return actual.map(x=>({factId:f.factId,source:x.source,relation:'calendar-day-only'}));
   const candidates=intakes.filter(x=>x.at.date===day),prior=new Map();
   for(const x of intakes.filter(x=>x.state==='taken'&&instant(x)<measurement).sort((a,b)=>instant(b)-instant(a)))if(!prior.has(x.productId))prior.set(x.productId,x);
   return [...candidates.map(x=>({factId:f.factId,source:ref(x),relation:instant(x)<measurement?'before':instant(x)===measurement?'same':'after'})),...[...prior.values()].filter(x=>!candidates.some(c=>c.id===x.id)).map(x=>({factId:f.factId,source:ref(x),relation:'last-prior'}))];
  });
  const ctx=contextEvents.filter(x=>x.status==='confirmed'&&(x.precision==='unknown'||x.from.slice(0,10)<=day&&(x.to||x.from).slice(0,10)>=day)).map(x=>({source:ref(x),category:x.category,label:x.label,value:x.value,unit:x.unit,certainty:x.precision==='unknown'?'unknown':x.precision==='day-range'||x.precision==='estimated-day'||x.certainty!=='reported'?'possible':'documented'}));
  if(confounded)quality.push({code:'CONFOUNDED_TIMELINE',scope:day});
  associations.push({date:day,factIds:facts.filter(f=>['exact-day','exact-time'].includes(f.datePrecision)&&f.collectedAt?.slice(0,10)===day).map(f=>f.factId),plans:matching,reportedIntakes:actual,intakeRelations,changes:events,context:ctx,confounded,causalInference:false});
 }
 return {planRows,doseChanges,associations,quality};
}
