// AP-04.01: subjective ordinal observations, never a clinical score.
export const MOOD_LABELS=Object.freeze(['Sehr schlecht','Schlecht','Durchschnittlich','Gut','Sehr gut']);
export const DAILY_SCHEMA=1;
const keys=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).sort().join(',')===k;
function dayValid(day){if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;const d=new Date(day+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===day;}
export function validateDailyInput(input,confirmed=false){
 if(!keys(input,'date,mood,note,offsetMinutes,time')||typeof input.note!=='string'||input.note.length>2000||
 !(input.mood===null||Number.isInteger(input.mood)&&input.mood>=1&&input.mood<=5)||
 !(input.date===''||dayValid(input.date))||!(input.time===''||typeof input.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time))||
 !(input.offsetMinutes===null||Number.isInteger(input.offsetMinutes)&&Math.abs(input.offsetMinutes)<=840)||
 (confirmed&&(!input.date||!input.time||input.offsetMinutes===null||input.mood===null)))throw Error('Ungültige oder unvollständige Tagesbeobachtung');
 return structuredClone(input);
}
export function localInput(now=new Date()){
 const pad=n=>String(n).padStart(2,'0');
 return {date:now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate()),time:pad(now.getHours())+':'+pad(now.getMinutes()),offsetMinutes:-now.getTimezoneOffset(),mood:null,note:''};
}
// User supplies local civil time and explicit UTC offset; never reinterpret an old entry in the current zone.
export function observedAt(input){validateDailyInput(input,true);return new Date(Date.parse(input.date+'T'+input.time+':00Z')-input.offsetMinutes*60000).toISOString();}
const ref=r=>({id:r.id,revision:r.revision});
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function validateDailyEntity(r,prior){
 if(r.kind!=='DailyEntry')return;
 const prev=prior.findLast(x=>x.id===r.id),p=r.payload;
 if(p.dailySchema===undefined){if(prev?.payload.dailySchema!==undefined)throw Error('Versionierter Tagesvertrag erforderlich');return;}
 if(p.dailySchema!==1||r.dataClass!=='synthetic'||!keys(p,'dailySchema,input,role,status,target')||!['draft','observation','day-summary'].includes(p.role))throw Error('Ungültiger Tagesvertrag');
 if(prev&&(prev.payload.dailySchema!==1||prev.payload.role!==p.role))throw Error('Tagesrolle unveränderlich');
 validateDailyInput(p.input,p.role==='observation'||p.status==='applied');
 if(p.role==='day-summary'){
  if(p.status!=='confirmed'||p.target!==null||!p.input.date||p.input.mood===null||p.input.time!==''||p.input.offsetMinutes!==null||!r.sourceRefs.length||(prev&&prev.payload.input.date!==p.input.date))throw Error('Ungültiger bestätigter Tageswert');
  if(prior.some(x=>x.kind==='DailyEntry'&&x.subjectId===r.subjectId&&x.payload.role==='day-summary'&&x.payload.input.date===p.input.date&&x.id!==r.id))throw Error('Tageswert existiert bereits');
  for(const src of r.sourceRefs){const t=prior.find(x=>x.id===src.id&&x.revision===src.revision);if(t?.kind!=='DailyEntry'||t.payload.role!=='observation'||t.payload.input.date!==p.input.date)throw Error('Ungültiger Tageswertbezug');}
 }else if(p.role==='observation'){
  if(p.status!=='confirmed'||p.target!==null||r.sourceRefs.length||Date.parse(observedAt(p.input))>Date.parse(r.recordedAt))throw Error('Ungültige bestätigte Beobachtung');
 }else{
  if(!['pending','applied','discarded'].includes(p.status)||(!prev&&p.status!=='pending')||(prev&&prev.payload.status!=='pending'))throw Error('Ungültiger Entwurfszustand');
  if(p.target!==null){
   if(!keys(p.target,'id,revision')||!prior.some(x=>x.id===p.target.id&&x.revision===p.target.revision&&x.subjectId===r.subjectId&&x.kind==='DailyEntry'&&x.payload.dailySchema===1&&x.payload.role==='observation'))throw Error('Ungültiges Korrekturziel');
  }
  if(!equal(r.sourceRefs,p.target?[p.target]:[]))throw Error('Ungültiger Entwurfsquellenbezug');
  if(prev&&p.status!=='applied'&&!equal(p.target,prev.payload.target))throw Error('Korrekturziel unveränderlich');
  if(p.status==='applied'){
   const t=prior.find(x=>x.id===p.target?.id&&x.revision===p.target?.revision);
   if(!t||!equal(t.payload.input,p.input)||(prev.payload.target&&(t.id!==prev.payload.target.id||t.revision!==prev.payload.target.revision+1)))throw Error('Übernahmebezug ungültig');
  }
 }
}
