// AP-05.02: user-reported context; no clinical interpretation or imputation.
import {validDay,normal} from '../treatment/contracts.js';
export const CONTEXT_KINDS=Object.freeze(['ContextEvent','ContextImport','ContextDraft']);
export const CATEGORIES=Object.freeze({nutrition:'Ernährung',fluid:'Flüssigkeit',cycle:'Zyklus',sleep:'Schlaf',stress:'Stress',activity:'Aktivität',weight:'Gewicht',custom:'Weitere Einflussfaktoren'});
export const FIELDS=Object.freeze(['category','label','precision','from','to','certainty','kind','value','unit','method','source','note']);
export const PRECISIONS=Object.freeze(['exact-day','exact-time','day-range','estimated-day','unknown']);
export const CERTAINTIES=Object.freeze(['reported','estimated','unknown']);
export const VALUE_KINDS=Object.freeze(['number','text','unknown']);
export const MAX_ROWS=25;
export const emptyInput=()=>({category:'custom',label:'',precision:'unknown',from:'',to:'',certainty:'unknown',kind:'unknown',value:'',unit:'',method:'',source:'',note:''});
const keys=(p,k)=>p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).sort().join(',')===k.slice().sort().join(',');
const txt=(x,n,required=false)=>typeof x==='string'&&x.length<=n&&(!required||!!x.trim());
const timeRe=/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/;
export const validInstant=s=>typeof s==='string'&&timeRe.test(s)&&validDay(s.slice(0,10))&&Number.isFinite(Date.parse(s));
export const ref=r=>({id:r.id,revision:r.revision});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function rawInput(p){if(!keys(p,FIELDS)||FIELDS.some(k=>!txt(p[k],k==='note'?1000:k==='label'?120: k==='value'?300:200)))throw Error('Ungültige Kontextfelder');return Object.fromEntries(FIELDS.map(k=>[k,p[k]]));}
const numeric=v=>/^[+-]?\d{1,12}(?:[.,]\d{1,9})?$/.test(v)&&Number.isFinite(Number(v.replace(',','.')));
export function inspectInput(raw){
 const p=rawInput(raw),errors=[],issues=[];
 if(!Object.hasOwn(CATEGORIES,p.category))errors.push('CATEGORY_UNKNOWN');
 if(!p.label.trim())errors.push('LABEL_MISSING');
 if(!PRECISIONS.includes(p.precision)||!CERTAINTIES.includes(p.certainty))errors.push('PRECISION_UNKNOWN');
 else if(p.precision==='unknown'){if(p.from||p.to)errors.push('UNKNOWN_WITH_DATE');else issues.push('DATE_UNKNOWN');}
 else if(p.precision==='exact-time'){if(!validInstant(p.from)||p.to&&(!validInstant(p.to)||Date.parse(p.to)<Date.parse(p.from)))errors.push('TIME_INVALID');}
 else if(p.precision==='day-range'){if(!validDay(p.from)||!validDay(p.to)||p.from>p.to)errors.push('RANGE_INVALID');else issues.push('DATE_RANGE');}
 else if(!validDay(p.from)||p.to)errors.push('DATE_INVALID');
 if(p.precision==='estimated-day'||p.certainty!=='reported')issues.push('UNCERTAIN');
 if(!VALUE_KINDS.includes(p.kind))errors.push('VALUE_KIND_UNKNOWN');
 else if(p.kind==='number'){if(!numeric(p.value))errors.push('NUMBER_INVALID');if(!p.unit.trim())issues.push('UNIT_UNKNOWN');}
 else if(p.kind==='text'){if(!p.value.trim()||p.unit)errors.push('TEXT_INVALID');else issues.push('QUALITATIVE');}
 else if(p.value||p.unit)errors.push('UNKNOWN_WITH_VALUE');else issues.push('VALUE_UNKNOWN');
 if(!p.source.trim())issues.push('SOURCE_UNKNOWN');
 if(!p.method.trim())issues.push('METHOD_UNKNOWN');
 return {input:p,errors,issues:[...new Set(issues)],numericValue:p.kind==='number'&&numeric(p.value)?p.value.replace(',','.'):null};
}
// No automatic conversion, aggregation or clinical eligibility.
export function identity(p){const t=p.precision==='exact-time'&&validInstant(p.from)?new Date(p.from).toISOString():p.from,u=p.precision==='exact-time'&&p.to&&validInstant(p.to)?new Date(p.to).toISOString():p.to;return [p.category,normal(p.label),p.precision,t,u];}
const canonicalNumber=v=>{let [i,f='']=v.replace(',','.').replace(/^\+/,'').split('.'),neg=i.startsWith('-');i=i.replace(/^-/,'').replace(/^0+(?=\d)/,'');f=f.replace(/0+$/,'');return (neg&&(i!=='0'||f)?'-':'')+i+(f?'.'+f:'');};
const valueKey=p=>[p.kind,p.kind==='number'&&numeric(p.value)?canonicalNumber(p.value):p.value.trim(),p.unit.trim()];
export function duplicateStatus(p,events,except=null){
 const others=events.filter(r=>r.id!==except&&r.payload.contextSchema===1&&r.payload.status==='confirmed'&&same(identity(r.payload.input),identity(p)));
 return others.some(r=>same(valueKey(r.payload.input),valueKey(p)))?'duplicate':others.length?'conflict':null;
}
const current=rs=>[...new Map(rs.map(x=>[x.id,x])).values()];
function source(prior,r,ref,kind){const x=prior.find(x=>x.id===ref?.id&&x.revision===ref.revision&&x.kind===kind&&x.subjectId===r.subjectId&&x.dataClass===r.dataClass);if(!x)throw Error('Ungültige Kontextquelle');return x;}
export function validateContextEntity(r,prior){
 if(!CONTEXT_KINDS.includes(r.kind))return;
 const p=r.payload,old=prior.findLast(x=>x.id===r.id);
 if(r.kind==='ContextEvent'&&p.contextSchema===undefined&&!old?.payload.contextSchema)return; // old generic test type
 if(p.contextSchema!==1||r.dataClass!=='synthetic'||old&&old.payload.contextSchema!==1)throw Error('Versionierter synthetischer Kontextvertrag erforderlich');
 const scope=current(prior.filter(x=>x.subjectId===r.subjectId&&x.dataClass===r.dataClass&&x.payload.contextSchema===1));
 if(r.kind==='ContextDraft'){
  if(!keys(p,['contextSchema','target','input','status','reason','separate'])||!['pending','cleared'].includes(p.status)||(!old&&p.status!=='pending')||typeof p.separate!=='boolean'||!txt(p.reason,500))throw Error('Ungültiger Kontextentwurf');
  rawInput(p.input);
  if(p.target){const t=source(prior,r,p.target,'ContextEvent');if(t.payload.contextSchema!==1||!same(r.sourceRefs,[p.target]))throw Error('Ungültiges Korrekturziel');}else if(r.sourceRefs.length)throw Error('Entwurfsquelle ungültig');
  if(scope.some(x=>x.kind===r.kind&&x.id!==r.id))throw Error('Kontextentwurf existiert bereits');
 }else if(r.kind==='ContextImport'){
  if(!keys(p,['contextSchema','documentId','digest','format','adapter','rows','committed'])||!['json','csv','xlsx'].includes(p.format)||p.adapter!=='TW-CONTEXT-1.0'||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>MAX_ROWS||!Array.isArray(p.committed)||r.sourceRefs.length!==1)throw Error('Ungültiger Kontextimport');
  const doc=source(prior,r,r.sourceRefs[0],'SourceDocument');if(doc.id!==p.documentId||doc.payload.digest!==p.digest)throw Error('Importquelle ungültig');
  if(scope.some(x=>x.kind===r.kind&&x.id!==r.id&&x.payload.digest===p.digest))throw Error('Import bereits vorhanden');
  for(const row of p.rows){if(!keys(row,['input','position','formula'])||!txt(row.position,200,true)||typeof row.formula!=='boolean')throw Error('Ungültige Importzeile');rawInput(row.input);}
  if(new Set(p.rows.map(x=>x.position)).size!==p.rows.length||!old&&p.committed.length||old&&(!same(old.payload.rows,p.rows)||old.payload.documentId!==p.documentId||old.payload.format!==p.format||old.payload.digest!==p.digest||!same(old.payload.committed,p.committed.slice(0,old.payload.committed.length))))throw Error('Originalimport unveränderlich');
  if(new Set(p.committed.map(x=>x.index)).size!==p.committed.length)throw Error('Importzeile mehrfach bestätigt');
  for(const c of p.committed){if(!keys(c,['index','id'])||!Number.isInteger(c.index)||c.index<0||c.index>=p.rows.length||!prior.some(x=>x.id===c.id&&x.kind==='ContextEvent'&&x.subjectId===r.subjectId&&x.payload.importId===r.id&&x.payload.rowIndex===c.index&&x.payload.contextSchema===1))throw Error('Ungültige bestätigte Importzeile');}
 }else{
  if(!keys(p,['contextSchema','input','status','importId','rowIndex','reason','separate','quality'])||!['confirmed','withdrawn'].includes(p.status)||!old&&p.status!=='confirmed'||typeof p.separate!=='boolean'||!txt(p.reason,500)||old&&!p.reason.trim())throw Error('Ungültiger Kontexteintrag');
  const q=inspectInput(p.input);if(q.errors.length||!same(p.quality,q.issues))throw Error('Kontextqualität ungültig: '+q.errors.join(', '));
  if(p.importId!==null){if(r.sourceRefs.length!==1)throw Error('Importbezug fehlt');const b=source(prior,r,r.sourceRefs[0],'ContextImport');if(b.id!==p.importId||!Number.isInteger(p.rowIndex)||!b.payload.rows[p.rowIndex]||b.payload.rows[p.rowIndex].formula||!old&&!same(b.payload.rows[p.rowIndex].input,p.input))throw Error('Importzeile nicht eindeutig');if(!old&&scope.some(x=>x.kind==='ContextEvent'&&x.payload.importId===p.importId&&x.payload.rowIndex===p.rowIndex))throw Error('Importzeile bereits bestätigt');}
  else if(p.rowIndex!==null||r.sourceRefs.length)throw Error('Ungültiger manueller Quellenbezug');
  if(old&&(old.payload.importId!==p.importId||old.payload.rowIndex!==p.rowIndex||!same(old.sourceRefs,r.sourceRefs)))throw Error('Originalquellenbezug unveränderlich');
  if(p.status==='confirmed'){const dup=duplicateStatus(p.input,scope.filter(x=>x.kind==='ContextEvent'),r.id);if(dup==='duplicate'||dup==='conflict'&&(!p.separate||!p.reason.trim()))throw Error(dup==='duplicate'?'Kontextdublette':'Konflikt: getrennten Eintrag ausdrücklich begründen');}
 }
}
