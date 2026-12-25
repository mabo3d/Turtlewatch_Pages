import {foldLabel} from './catalog.js';
import {normalizeDate} from './recognition.js';
export const ADAPTER_VERSION='1.0.0', MAX_ROWS=50, MAX_SELECTED=15;
const headers={rawLabel:['parameter','analyt','analyte','untersuchung','test','bezeichnung','laborwert'],rawValue:['wert','value','ergebnis','result','messwert'],rawUnit:['einheit','unit'],rawReference:['referenz','referenzbereich','normbereich','reference','reference range'],rawDate:['entnahmedatum','blutentnahme','datum','date'],rawReportDate:['befunddatum','druckdatum','report date'],rawFlag:['flag','status','kennzeichnung'],lower:['untergrenze','lower'],upper:['obergrenze','upper'],sampleCode:['probenkennung','sample code']};
const fail=m=>{throw Error(m);};
export function parseCSV(text,delimiter){
 if(![';',',','\t'].includes(delimiter))fail('Trennzeichen ausdrücklich wählen');
 text=text.replace(/^\uFEFF/,'');let rows=[],row=[],field='',quoted=false,closed=false;
 const push=()=>{if(field.length>8000||row.length>=100)fail('CSV-Zell-/Spaltenlimit');row.push(field);field='';closed=false;};
 const line=()=>{push();if(rows.length>=5000)fail('CSV-Zeilenlimit');rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c===delimiter){push();continue;}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}
  if(closed)fail('Ungültiges CSV-Quoting');
  if(c==='"'){if(field)fail('Ungültiges CSV-Quoting');quoted=true;}else field+=c;
 }
 if(quoted)fail('Nicht geschlossenes CSV-Feld');
 if(field||row.length||closed)line();
 return rows;
}
const scalar=(v)=>{if(v===null||v===undefined)return '';if(typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return String(v);fail('Ungültiger JSON-Feldtyp');};
const rowLimit=rows=>{if(!rows.length)fail('Keine zuordenbaren Laborzeilen');if(rows.length>MAX_ROWS)fail('Maximal '+MAX_ROWS+' Messkandidaten pro Datei; Bereich/Datei vorher aufteilen');return rows;};
function rawFieldCheck(input){for(const [k,v] of Object.entries(input)){if(typeof v!=='string'||v.length>(k==='rawLabel'?120:['rawUnit','rawDate','rawReportDate','rawFlag','lower','upper'].includes(k)?80:k==='sampleCode'?120:500))fail('Laborfeld zu lang: '+k);}return input;}
export function tableRows(rows,sheet,type,{headerRow=1,startRow=1,endRow=5000}={}){
 const head=rows.find(r=>r.number===headerRow);if(!head)fail('Kopfzeile fehlt: '+sheet);
 const keys=head.cells.map(c=>foldLabel(c.text));const map={};
 for(const [field,names] of Object.entries(headers)){
  const hits=keys.flatMap((k,i)=>names.includes(k)?[i]:[]);
  if(hits.length>1)fail('Mehrdeutige Spalte: '+field);if(hits.length)map[field]=hits[0];
 }
 const dates=head.cells.flatMap((c,i)=>!c.formula&&normalizeDate(c.text)?[{i,date:c.text}]:[]);
 if(map.rawLabel===undefined||(!dates.length&&map.rawValue===undefined)||dates.length&&map.rawValue!==undefined)fail('Parameter-/Wertkopf oder historische Datumsspalten nicht eindeutig: '+sheet);
 if(dates.length&&map.rawDate!==undefined)fail('Historische Datumsspalten und Entnahmespalte nicht kombinieren');
 const output=[];
 for(const r of rows.filter(r=>r.number>headerRow&&r.number>=startRow&&r.number<=endRow)){
  if(!r.cells.some(c=>c.text||c.formula))continue;
  const at=i=>r.cells[i]??{text:'',raw:'',formula:false,cached:false};
  for(const d of dates.length?dates:[{i:map.rawValue,date:null}]){
   const input={},fields={},warnings=[];
   for(const [k,i] of Object.entries({...map,rawValue:d.i})){
    const c=at(i);input[k]=c.text;fields[k]={row:r.number,column:i+1};
    if(c.formula)warnings.push(k+': '+(c.cached?'FORMULA_CACHE':'FORMULA_MISSING'));
   }
   if(d.date!==null){input.rawDate=d.date;fields.rawDate={row:headerRow,column:d.i+1};}
   // Do not quietly omit nonempty rows lacking a parameter or value.
   output.push({input:rawFieldCheck(input),source:{type,sheet,row:r.number,column:d.i+1,fields},original:{header:head.cells,row:r.cells},warnings});
  }
 }
 return output;
}
export function jsonRows(text){
 let data;try{data=JSON.parse(text);}catch{fail('Ungültiges JSON');}
 if(!data||Array.isArray(data)||data.schemaVersion!==1||!Array.isArray(data.rows))fail('JSON benötigt schemaVersion 1 und rows[]');
 const aliases={rawLabel:'parameter',rawValue:'value',rawUnit:'unit',rawDate:'date',rawReportDate:'reportDate',rawReference:'reference',rawFlag:'flag',lower:'lower',upper:'upper',sampleCode:'sampleCode'};
 return rowLimit(data.rows.map((r,i)=>{
  if(!r||Array.isArray(r)||typeof r!=='object'||typeof r.parameter!=='string'||!Object.hasOwn(r,'value'))fail('Ungültige JSON-Zeile '+(i+1));
  const fields={},input={};for(const [k,v] of Object.entries(aliases))if(Object.hasOwn(r,v)){input[k]=scalar(r[v]);fields[k]='/rows/'+i+'/'+v;}
  return {input:rawFieldCheck(input),source:{type:'json',path:'/rows/'+i,fields},original:r,warnings:[]};
 }));
}
const mime={csv:'text/csv',json:'application/json',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
export async function readStructured(file,{delimiter=';',sheet='',headerRow=1,startRow=1,endRow=5000}={}){
 if(!file||file.size<1||file.size>15*1024*1024)fail('Datei fehlt oder größer als 15 MiB');
 const type=file.name.split('.').pop().toLowerCase();if(!Object.hasOwn(mime,type))fail('Nur CSV, JSON und XLSX (keine Makros/Altformate)');
 if(![headerRow,startRow,endRow].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=5000)||startRow>endRow)fail('Ungültiger Zeilenbereich');
 const bytes=new Uint8Array(await file.arrayBuffer());let rows;
 if(type==='xlsx'){
  const {extractXlsx}=await import('./xlsx.js'),data=extractXlsx(bytes);
  const selected=sheet?data.raw.filter(s=>s.sheet===sheet):data.raw;
  if(!selected.length)fail('Arbeitsblatt fehlt');
  rows=rowLimit(selected.flatMap(s=>tableRows(s.rows,s.sheet,type,{headerRow,startRow,endRow})));
 }else{
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('Nur gültiges UTF-8 unterstützt');}
  if(type==='json')rows=jsonRows(text);
  else rows=rowLimit(tableRows(parseCSV(text,delimiter).map((cells,i)=>({number:i+1,cells:cells.map(text=>({text,raw:text,formula:false,cached:false}))})),null,type,{headerRow,startRow,endRow}));
 }
 return {type,name:file.name,mimeType:mime[type],bytes,rows,options:{delimiter:type==='csv'?delimiter:null,sheet:type==='xlsx'?sheet:null,headerRow,startRow,endRow}};
}
