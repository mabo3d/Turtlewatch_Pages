// Only the specifically documented identity conversion from Analysis v1.1 §4.1.
export const UNIT_RULE='TW-UNIT-TSH-EQUIVALENCE-1.0';
export function comparableUnit(o){
 if(o.unitStatus!=='verified'||typeof o.unit!=='string'||!o.unit.trim())return null;
 if(o.analyteId==='TSH'&&['µIU/ml','mIU/L'].includes(o.unit))return {unit:'mIU/L',rule:UNIT_RULE,factor:1};
 return {unit:o.unit,rule:null,factor:1};
}
export function exactDay(o){return ['exact-day','exact-time'].includes(o.datePrecision)&&typeof o.collectedAt==='string'?o.collectedAt.slice(0,10):null;}
export function instant(o){return o.datePrecision==='exact-time'&&typeof o.collectedAt==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(o.collectedAt)?Date.parse(o.collectedAt):NaN;}
const cmp=(a,b)=>a.collectedAt.localeCompare(b.collectedAt)||a.observationId.localeCompare(b.observationId);
export function delta(old,next){
 const difference=next-old,percent=old===0?null:100*(difference/Math.abs(old));
 return {delta:Number.isFinite(difference)?difference:null,percent:Number.isFinite(percent)?percent:null};
}
function pair(a,b,ambiguous){
 const au=comparableUnit(a),bu=comparableUnit(b),reasons=[];
 if(a.conflict||b.conflict)reasons.push('OBSERVATION_CONFLICT');
 if(a.comparator!=='EQ'||b.comparator!=='EQ'||!Number.isFinite(a.value)||!Number.isFinite(b.value))reasons.push('NOT_POINT_VALUE');
 if(!au||!bu||au.unit!==bu.unit)reasons.push('UNIT_INCOMPATIBLE');
 if(!a.method||!b.method||a.method!==b.method)reasons.push('METHOD_UNCONFIRMED_OR_INCOMPATIBLE');
 if(!a.sampleType||!b.sampleType||a.sampleType!==b.sampleType)reasons.push('MATERIAL_UNCONFIRMED_OR_INCOMPATIBLE');
 if(!a.labName||!b.labName||a.labName!==b.labName)reasons.push('LAB_COMPATIBILITY_UNCONFIRMED');
 const same=exactDay(a)===exactDay(b),ai=instant(a),bi=instant(b);
 if(ambiguous||same&&!(Number.isFinite(ai)&&Number.isFinite(bi)&&ai<bi)||!same&&Number.isFinite(ai)&&Number.isFinite(bi)&&ai>=bi)reasons.push('TIME_ORDER_UNCERTAIN');
 const days=(Date.parse(exactDay(b)+'T00:00:00Z')-Date.parse(exactDay(a)+'T00:00:00Z'))/86400000;
 const base={analyteId:a.analyteId,from:a.factId,to:b.factId,days,unit:au&&bu&&au.unit===bu.unit?au.unit:null,conversionRules:[...new Set([au?.rule,bu?.rule].filter(Boolean))]};
 if(reasons.length)return {...base,status:'NOT_COMPARABLE',delta:null,percent:null,reasons};
 const d=delta(a.value,b.value);return {...base,...d,status:d.delta===null?'NOT_COMPARABLE':'COMPARABLE',reasons:d.delta===null?['NUMERIC_OVERFLOW']:d.percent===null&&a.value!==0?['PERCENT_OVERFLOW']:[]};
}
export function trends(facts){
 const groups=new Map();
 for(const f of facts){if(!f.identityVerified||!exactDay(f))continue;if(!groups.has(f.analyteId))groups.set(f.analyteId,[]);groups.get(f.analyteId).push(f);}
 const out=[];
 for(const [analyteId,rows] of groups){
  rows.sort((a,b)=>exactDay(a).localeCompare(exactDay(b))||(Number.isFinite(instant(a))&&Number.isFinite(instant(b))?instant(a)-instant(b):cmp(a,b)));
  if(rows.length===1){out.push({analyteId,status:'SINGLE_OBSERVATION',factIds:[rows[0].factId]});continue;}
  const ambiguous=new Set();
  for(const d of new Set(rows.map(exactDay))){const day=rows.filter(x=>exactDay(x)===d);if(day.length>1&&(day.some(x=>!Number.isFinite(instant(x)))||new Set(day.map(instant)).size!==day.length))ambiguous.add(d);}
  for(let i=1;i<rows.length;i++)out.push(pair(rows[i-1],rows[i],ambiguous.has(exactDay(rows[i-1]))||ambiguous.has(exactDay(rows[i]))));
 }
 return out;
}
