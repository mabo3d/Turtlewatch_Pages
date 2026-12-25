// D039: exact technical amount arithmetic, synthetic data only. No clinical dosing or uptake model.
import {cycleDay} from './cycle.js';
const DAY=86400000;
const gcd=(a,b)=>{a=a<0n?-a:a;while(b)[a,b]=[b,a%b];return a||1n;};
const rat=(n,d=1n)=>{if(d<=0n)throw Error('Ungültiger Nenner');const g=gcd(n,d);return {n:n/g,d:d/g};};
const add=(a,b)=>rat(a.n*b.d+b.n*a.d,a.d*b.d);
const mul=(a,b)=>rat(a.n*b.n,a.d*b.d);
const sub=(a,b)=>add(a,rat(-b.n,b.d));
const abs=a=>rat(a.n<0n?-a.n:a.n,a.d);
const cmp=(a,b)=>{const v=a.n*b.d-b.n*a.d;return v<0n?-1:v>0n?1:0;};
const zero=()=>rat(0n);
export function decimal(s){
 if(typeof s!=='string'||!/^\d{1,12}(?:\.\d{1,9})?$/.test(s))throw Error('Menge als nichtnegative Dezimalzahl eingeben');
 const [a,b='']=s.split('.');return rat(BigInt(a+b),10n**BigInt(b.length));
}
export function exactText(v){
 const sign=v.n<0n?'-':'',n=v.n<0n?-v.n:v.n;let d=v.d,k=0;
 while(d%2n===0n)d/=2n;while(d%5n===0n)d/=5n;
 if(d!==1n)return v.n+'/'+v.d;
 let whole=n/v.d,rem=n%v.d,s='';while(rem){rem*=10n;s+=String(rem/v.d);rem%=v.d;if(++k>100)throw Error('Dezimalgrenze');}
 return sign+whole+(s?'.'+s:'');
}
const mass=Object.freeze({'µg':1n,'μg':1n,'ug':1n,mg:1000n,g:1000000n});
export const amountUnits=Object.freeze(['µg','mg','g','TEST-U']);
const factor=u=>Object.hasOwn(mass,u)?mass[u]:null;
function convert(value,from,to){
 if(from===to&&amountUnits.includes(to))return value;
 const f=factor(from),t=factor(to);if(f===null||t===null)throw Error('Einheiten nicht vergleichbar');
 return mul(value,rat(f,t));
}
const parseDate=d=>{if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error('Kalendertag erforderlich');const t=Date.parse(d+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d)throw Error('Ungültiger Kalendertag');return t;};
const dayText=t=>new Date(t).toISOString().slice(0,10);
export function bounds(date,period){
 const t=parseDate(date),d=new Date(t);let start=t,end=t+DAY;
 if(period==='week'){start=t-((d.getUTCDay()+6)%7)*DAY;end=start+7*DAY;}
 else if(period==='month'){d.setUTCDate(1);start=d.getTime();d.setUTCMonth(d.getUTCMonth()+1);end=d.getTime();}
 else if(period!=='day')throw Error('Unbekannter Zeitraum');
 return {start:dayText(start),end:dayText(end),days:(end-start)/DAY};
}
export function targetTotal(target,mode,days){
 const v=decimal(target);if(v.n<=0n||!['daily','weekly'].includes(mode)||!Number.isInteger(days)||days<1||days>31)throw Error('Positives Soll und gültiger Zeitraum erforderlich');
 return exactText(mul(v,rat(BigInt(days),mode==='weekly'?7n:1n)));
}
export function validDivisors(ds){return Array.isArray(ds)&&ds.length>0&&ds.length<=8&&ds[0]===1&&ds.every((v,i)=>Number.isInteger(v)&&v>=1&&v<=16&&(i===0||ds[i-1]<v));}
function fraction(s){if(typeof s==='string'&&/^\d{1,3}\/\d{1,2}$/.test(s)){const [n,d]=s.split('/').map(BigInt);return rat(n,d);}return decimal(s);}
function allowed(v,ds){return validDivisors(ds)&&ds.some(d=>(v.n*BigInt(d))%v.d===0n);}
function strength(c){if(!c||c.status!=='confirmed'||!validDivisors(c.divisors)||!amountUnits.includes(c.unit))throw Error('Konfiguration fehlt');const x=decimal(c.strength);if(x.n<=0n)throw Error('Wirkstärke fehlt');return x;}
export function tabletAmount(c,count){const v=fraction(count),x=strength(c);if(v.n<=0n||!allowed(v,c.divisors))throw Error('Teilmenge nicht belegt');return exactText(mul(x,v));}
// Only user-provided, already authorized options for each slot; never invent a slot or change a plan.
// Bounded exhaustive comparison; show equal results independently, not a medical ranking.
export function compareWeekly(c,target,options,{allowZero=false,confirmed=false}={}){
 const x=strength(c),goal=decimal(target);
 if(!confirmed||goal.n<=0n||!Array.isArray(options)||options.length!==7)throw Error('Sieben vorab bestätigte Wochentage erforderlich');
 const lists=options.map(values=>{if(!Array.isArray(values)||values.length<1||values.length>4)throw Error('Je Tag 1–4 ausdrücklich zulässige Varianten');
  const a=values.map(fraction);if(a.some(v=>v.n<0n||v.n===0n&&!allowZero||!allowed(v,c.divisors)||cmp(v,rat(16n))>0)||new Set(a.map(exactText)).size!==a.length)throw Error('Nicht belegte oder nicht freigegebene Teilmenge');return a;});
 const result=[];function visit(i,parts,total,free){if(i===7){const diff=sub(total,goal);result.push({parts:parts.map(exactText),total:exactText(total),difference:exactText(diff),distance:exactText(abs(diff)),percent:exactText(mul(diff,rat(100n*goal.d,goal.n))),exact:diff.n===0n,_d:abs(diff)});return;}
 for(const a of lists[i]){if(a.n===0n&&free>=1)continue;visit(i+1,[...parts,a],add(total,mul(a,x)),free+(a.n===0n?1:0));}}
 visit(0,[],zero(),0);result.sort((a,b)=>cmp(a._d,b._d));return {count:result.length,variants:result.slice(0,50).map(({_d,...v})=>v),truncated:result.length>50};
}
function match(p,date){if(p.startEarliest!==null&&date<p.startEarliest||p.endLatest!==null&&date>=p.endLatest)return 'outside';if(p.startLatest!==null&&date>=p.startLatest&&(p.endEarliest===null||date<p.endEarliest))return 'certain';return 'possible';}
function configAt(model,record,date){const p=record.sourceRefs?.find(x=>x.id===record.payload.productId);return (model.tablets??[]).filter(x=>x.payload.productId===record.payload.productId&&x.payload.effectiveFrom<=date&&x.sourceRefs?.some(r=>r.id===p?.id&&r.revision===p?.revision)).sort((a,b)=>b.payload.effectiveFrom.localeCompare(a.payload.effectiveFrom))[0];}
function eventValue(model,record,date,value,unit,to){
 if(value===null)throw Error('Menge fehlt');
 if(['Tablette','Tabletten'].includes(unit)){const c=configAt(model,record,date)?.payload;if(!c)throw Error('Belegte historische Tablettenkonfiguration fehlt');const v=fraction(value);if(!allowed(v,c.divisors)||v.n<=0n)throw Error('Teilmenge nicht belegt');return convert(mul(strength(c),v),c.unit,to);}
 return convert(decimal(value),unit,to);
}
// Aggregate only explicit plans/records. Absence of intake reports is unknown, not zero.
export function summarizeAmounts(model,productId,date,period,unit){
 if(!amountUnits.includes(unit))throw Error('Vergleichseinheit fehlt');const range=bounds(date,period);
 let planned=zero(),actual=zero(),planKnown=0,actualKnown=0,actualMissing=0,planMissing=0,actualEvents=0;
 const planIssues=new Set(),actualIssues=new Set(),sources=new Map();
 const remember=r=>sources.set(r.id+':'+r.revision,{id:r.id,revision:r.revision});
 for(let t=parseDate(range.start);t<parseDate(range.end);t+=DAY){const d=dayText(t);
  const plans=model.intervals.filter(r=>r.payload.productId===productId&&r.payload.status==='planned'&&match(r.payload,d)!=='outside');
  plans.forEach(remember);
  let expected=null;
  if(plans.length===1&&match(plans[0].payload,d)==='certain'&&plans[0].payload.cycle){
   const r=plans[0],cycle=cycleDay(r.payload.cycle,d);
   if(cycle){expected=cycle.slots.length;try{let sum=zero();for(const slot of cycle.slots){sum=add(sum,eventValue(model,r,d,slot.amount,slot.unit,unit));const cfg=configAt(model,r,d);if(cfg&&['Tablette','Tabletten'].includes(slot.unit))remember(cfg);}planned=add(planned,sum);planKnown++;}catch(e){planMissing++;planIssues.add(e.message);}}
   else{planMissing++;planIssues.add('Zyklusdatum unbekannt');}
  }else{planMissing++;planIssues.add(plans.length>1?'Überlappende Pläne':'Kein eindeutiger strukturierter Plan');}
  const reports=model.intakes.filter(r=>r.payload.productId===productId&&r.payload.status==='confirmed'&&r.payload.at.date===d);
  let complete=reports.length>0&&expected!==null&&reports.length===expected;
  if(complete){const slots=cycleDay(plans[0].payload.cycle,d).slots;complete=slots.every(slot=>slot.time!==null&&reports.some(r=>r.payload.at.time===slot.time&&r.payload.intervalId===plans[0].id&&r.sourceRefs.some(x=>x.id===plans[0].id&&x.revision===plans[0].revision)));}
  for(const r of reports){remember(r);const p=r.payload;if(p.state==='skipped'){actualEvents++;continue;}if(p.state!=='taken'){complete=false;actualIssues.add('Unbekannter Einnahmebericht');continue;}try{actual=add(actual,eventValue(model,r,d,p.amount,p.unit,unit));actualEvents++;const cfg=configAt(model,r,d);if(cfg&&['Tablette','Tabletten'].includes(p.unit))remember(cfg);}catch(e){complete=false;actualIssues.add(e.message);}}
  if(complete)actualKnown++;else{actualMissing++;actualIssues.add('Tagesabdeckung nicht vollständig belegt');}
 }
 return {range,unit,planned:{knownTotal:planKnown?exactText(planned):null,complete:planMissing===0,knownDays:planKnown,missingDays:planMissing,issues:[...planIssues]},actual:{knownTotal:actualEvents?exactText(actual):null,complete:actualMissing===0,knownDays:actualKnown,missingDays:actualMissing,issues:[...actualIssues]},sources:[...sources.values()]};
}
export function compareDaily(c,target,values,{confirmed=false}={}){
 const x=strength(c),goal=decimal(target);if(!confirmed||goal.n<=0n||!Array.isArray(values)||values.length<1||values.length>4)throw Error('Bestätigte Tagesvarianten erforderlich');
 const parts=values.map(fraction);if(parts.some(v=>v.n<=0n||!allowed(v,c.divisors)||cmp(v,rat(16n))>0)||new Set(parts.map(exactText)).size!==parts.length)throw Error('Nicht belegte Teilmenge');
 const variants=parts.map(v=>{const total=mul(x,v),d=sub(total,goal);return {parts:[exactText(v)],total:exactText(total),difference:exactText(d),distance:exactText(abs(d)),percent:exactText(mul(d,rat(100n*goal.d,goal.n))),exact:d.n===0n,_d:abs(d)};}).sort((a,b)=>cmp(a._d,b._d)).map(({_d,...v})=>v);return {variants,count:variants.length,truncated:false};
}
