import {ref,inspectInput,duplicateStatus,rawInput,emptyInput} from './contracts.js';
import {digestHex} from '../core/repository-crypto.js';
const cmd=(sid,kind,payload,sourceRefs=[],old=null,newEntityId)=>({type:old?'reviseEntity':'createEntity',kind,subjectId:sid,dataClass:'synthetic',payload:{contextSchema:1,...payload},sourceRefs,...(old?{id:old.id,expectedEntityRevision:old.revision}:newEntityId?{newEntityId}:{})});
export async function readContext(s,sid){
 const all=(await Promise.all(['ContextEvent','ContextImport','ContextDraft'].map(k=>s.entities(sid,'synthetic',k)))).flat().filter(x=>x.payload.contextSchema===1);
 const documents=await s.entities(sid,'synthetic','SourceDocument');
 return {documents,events:all.filter(x=>x.kind==='ContextEvent'),imports:all.filter(x=>x.kind==='ContextImport'),draft:all.find(x=>x.kind==='ContextDraft')??null};
}
async function current(s,sid,rev){if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');const m=await readContext(s,sid);if(await s.revision()!==rev)throw Error('Repository-Revisionskonflikt');return m;}
const confirm=c=>{if(c!=='BESTÄTIGEN')throw Error('Ausdrückliche Bestätigung erforderlich');};
function event(sid,input,old=null,{reason='',separate=false,importId=null,rowIndex=null,refs=[],newId}={}){
 const q=inspectInput(input);if(q.errors.length)throw Error(q.errors.join(', '));
 return cmd(sid,'ContextEvent',{input:q.input,status:'confirmed',importId:old?.payload.importId??importId,rowIndex:old?.payload.rowIndex??rowIndex,reason,separate,quality:q.issues},old?.sourceRefs??refs,old,newId);
}
export async function saveContextDraft(s,sid,{input,target=null,reason='',separate=false},rev){
 const m=await current(s,sid,rev);rawInput(input);
 return s.commit(cmd(sid,'ContextDraft',{input,target,reason,separate,status:'pending'},target?[target]:[],m.draft),rev);
}
const clear=(sid,d)=>cmd(sid,'ContextDraft',{input:emptyInput(),target:null,reason:'',separate:false,status:'cleared'},[],d);
export async function discardContextDraft(s,sid,rev){const m=await current(s,sid,rev);if(!m.draft||m.draft.payload.status!=='pending')throw Error('Kein Entwurf');return s.commit(clear(sid,m.draft),rev);}
export async function confirmContext(s,sid,rev,c){
 confirm(c);const m=await current(s,sid,rev),d=m.draft;if(d?.payload.status!=='pending')throw Error('Entwurf fehlt');
 const p=d.payload,old=p.target?m.events.find(x=>x.id===p.target.id&&x.revision===p.target.revision):null;if(p.target&&!old)throw Error('Korrekturziel verändert');
 return (await s.commitBatch([event(sid,p.input,old,{reason:p.reason,separate:p.separate}),clear(sid,d)],rev))[0];
}
export async function withdrawContext(s,sid,old,reason,rev,c){confirm(c);const m=await current(s,sid,rev),o=m.events.find(x=>x.id===old.id&&x.revision===old.revision);if(!o||!reason.trim())throw Error('Revision/Begründung fehlt');return s.commit(cmd(sid,'ContextEvent',{...o.payload,status:'withdrawn',reason},o.sourceRefs,o),rev);}
export function previewContextRows(batch,m){return batch.payload.rows.map((r,i)=>({index:i,...r,...inspectInput(r.input),duplicate:duplicateStatus(r.input,m.events),withinFile:duplicateStatus(r.input,batch.payload.rows.slice(0,i).filter(x=>!x.formula&&!inspectInput(x.input).errors.length).map((x,n)=>({id:String(n),payload:{contextSchema:1,status:'confirmed',input:x.input}}))),committed:batch.payload.committed.some(c=>c.index===i)}));}
export async function stageContext(s,sid,parsed,rev){
 const m=await current(s,sid,rev),digest=await digestHex(parsed.bytes),existing=m.imports.find(x=>x.payload.digest===digest);
 if(existing)return {batch:existing,duplicate:true};
 const rows=parsed.rows,records=await s.addDocumentBatch(sid,parsed,rev,doc=>[cmd(sid,'ContextImport',{documentId:doc.id,digest,format:parsed.format,adapter:'TW-CONTEXT-1.0',rows,committed:[]},[ref(doc)])]);
 return {batch:records[1],duplicate:false};
}
export async function confirmContextImport(s,sid,batchId,batchRevision,indices,rev,c){
 confirm(c);const m=await current(s,sid,rev),b=m.imports.find(x=>x.id===batchId);
 if(!b||b.revision!==batchRevision||!Array.isArray(indices)||!indices.length||indices.length>15||new Set(indices).size!==indices.length)throw Error('Ungültige Importauswahl');
 const original=await s.readDocument(sid,b.payload.documentId);original.bytes.fill(0);
 const commands=[],committed=[...b.payload.committed],working=[...m.events];
 for(const index of indices){const r=b.payload.rows[index];if(!Number.isInteger(index)||!r||r.formula||committed.some(x=>x.index===index))throw Error('Importzeile nicht übernehmbar');
  const d=duplicateStatus(r.input,working);if(d)throw Error('Importkonflikt/Dublette: '+r.position);
  const id=crypto.randomUUID(),command=event(sid,r.input,null,{importId:b.id,rowIndex:index,refs:[ref(b)],newId:id});commands.push(command);committed.push({index,id});working.push({kind:'ContextEvent',id,payload:command.payload});
 }
 return s.commitBatch([...commands,cmd(sid,'ContextImport',{...b.payload,committed},b.sourceRefs,b)],rev);
}
export function contextForDay(m,day){return m.events.filter(r=>r.payload.status==='confirmed').map(record=>{const p=record.payload.input,from=p.from.slice(0,10),to=p.to.slice(0,10)||from;return {record,match:p.precision==='unknown'?'unknown':from<=day&&day<=to?(['day-range','estimated-day'].includes(p.precision)||p.certainty!=='reported'?'possible':'documented'):'outside'};}).filter(x=>x.match!=='outside');}
