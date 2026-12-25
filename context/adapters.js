// Deliberately strict, versioned Turtlewatch context interchange format.
// Existing hardened CSV parser and XLSX raw cell reader are reused; no lab mapping.
import {parseCSV} from '../lab/structured.js';
import {FIELDS,MAX_ROWS,rawInput} from './contracts.js';
const MAX_BYTES=2*1024*1024;
const asRow=(input,position,formula=false)=>({input:rawInput(input),position,formula});
const normalize=(obj)=>{if(!obj||Object.keys(obj).sort().join(',')!==[...FIELDS].sort().join(','))throw Error('Kontextfelder fehlen oder sind unbekannt');return Object.fromEntries(FIELDS.map(k=>[k,obj[k]===null?'':typeof obj[k]==='string'?obj[k]:k==='value'&&typeof obj[k]==='number'&&Number.isFinite(obj[k])?String(obj[k]):(()=>{throw Error('Ungültiger Feldtyp '+k)})()]));};
export function rowsFromTable(rows,positionPrefix){
 const head=rows[0];if(!head||head.cells.some(c=>c.formula)||head.cells.length!==FIELDS.length||new Set(head.cells.map(c=>c.text)).size!==FIELDS.length||FIELDS.some(k=>!head.cells.find(c=>c.text===k)))throw Error('Exakte Kontext-Kopfzeile erforderlich');
 const order=Object.fromEntries(head.cells.map((c,i)=>[c.text,i]));
 return rows.slice(1).filter(r=>r.cells.some(c=>c.text||c.formula)).map(r=>{
  if(r.cells.length>FIELDS.length)throw Error('Zusätzliche Spalte in Zeile '+r.number);
  return asRow(Object.fromEntries(FIELDS.map(k=>[k,r.cells[order[k]]?.text??''])),positionPrefix+' Zeile '+r.number,r.cells.some(c=>c.formula));
 });
}
export async function parseContextFile(file,{delimiter=';',sheet=''}={}){
 if(!file||file.size<1||file.size>MAX_BYTES)throw Error('Kontextdatei bis 2 MiB auswählen');
 const format=file.name.split('.').at(-1).toLowerCase(),bytes=new Uint8Array(await file.arrayBuffer());let rows;
 if(format==='json'){
  let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('Ungültiges UTF-8/JSON');}
  if(!data||Object.keys(data).sort().join(',')!=='format,rows,schemaVersion'||data.format!=='turtlewatch-context'||data.schemaVersion!==1||!Array.isArray(data.rows))throw Error('Nur turtlewatch-context JSON Schema 1');
  rows=data.rows.map((r,i)=>asRow(normalize(r),'/rows/'+i));
 }else if(format==='csv'){
  const parsed=parseCSV(new TextDecoder('utf-8',{fatal:true}).decode(bytes),delimiter);rows=rowsFromTable(parsed.map((r,i)=>({number:i+1,cells:r.map(text=>({text,formula:false}))})),'CSV');
 }else if(format==='xlsx'){
  const {extractXlsx}=await import('../lab/xlsx.js'),parsed=extractXlsx(bytes);const found=parsed.raw.find(x=>x.sheet===sheet);
  if(!found)throw Error('Exakten Blattnamen wählen: '+parsed.raw.map(x=>x.sheet).join(', '));
  rows=rowsFromTable(found.rows,sheet);
 }else throw Error('Nur CSV, JSON oder XLSX im Turtlewatch-Kontextformat');
 if(!rows.length||rows.length>MAX_ROWS)throw Error('1–'+MAX_ROWS+' Kontextzeilen pro Datei');
 // Repository payload bound; reject oversized input rather than silently truncating.
 if(new TextEncoder().encode(JSON.stringify(rows)).length>45000)throw Error('Kontextzeilen zu groß; Datei teilen');
 return {name:file.name,mimeType:({json:'application/json',csv:'text/csv',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})[format],bytes,format,rows};
}
