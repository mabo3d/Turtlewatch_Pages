import {kek,encrypt,decrypt,ITERATIONS} from './crypto.js';
import {validateState,summarizeState} from './repository-contracts.js';
import {digestHex} from './repository-crypto.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const MAGIC=enc.encode('TWBACKUP'),HEADER=41,VERSION=1;
export const MAX_BACKUP_BYTES=64*1024*1024,MAX_DOCUMENT_TOTAL=24*1024*1024;
const MAX_PLAIN=48*1024*1024;
const random=n=>crypto.getRandomValues(new Uint8Array(n));
export function toBase64(bytes){
  let s='';for(let i=0;i<bytes.length;i+=24576)s+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));return s;
}
export function fromBase64(s,length){
  if(typeof s!=='string'||s.length!==4*Math.ceil(length/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Ungültige Dokumentkodierung');
  const raw=atob(s),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(bytes.length!==length||toBase64(bytes)!==s)throw Error('Ungültige Dokumentlänge');return bytes;
}
export async function validateBackupPayload(p){
  if(!p||p.version!==1||p.environment!=='synthetic'||Object.keys(p).sort().join(',')!=='documents,environment,state,version'||!Array.isArray(p.documents))throw Error('Backup-Format nicht unterstützt');
  validateState(p.state);
  const docs=p.state.records.filter(r=>r.kind==='SourceDocument'),total=docs.reduce((sum,r)=>sum+r.payload.byteLength,0);
  if(total>MAX_DOCUMENT_TOTAL||docs.length!==p.documents.length)throw Error('Backup-Dokumentumfang ungültig');
  const found=new Map();for(const x of p.documents){if(!x||Object.keys(x).sort().join(',')!=='data,id'||found.has(x.id))throw Error('Doppelte oder ungültige Quelle');found.set(x.id,x.data);}
  for(const doc of docs){const bytes=fromBase64(found.get(doc.id),doc.payload.byteLength);try{if(await digestHex(bytes)!==doc.payload.digest)throw Error('Dokumentintegrität verletzt');}finally{bytes.fill(0);}}
  return p;
}
export async function sealBackup(payload,pass){
  await validateBackupPayload(payload);
  const header=new Uint8Array(HEADER);header.set(MAGIC);header[8]=VERSION;new DataView(header.buffer).setUint32(9,ITERATIONS);header.set(random(16),13);header.set(random(12),29);
  const plain=enc.encode(JSON.stringify(payload));if(plain.length>MAX_PLAIN){plain.fill(0);throw Error('Backup überschreitet Testlimit');}
  try{
    const cipher=new Uint8Array(await encrypt(await kek(pass,header.subarray(13,29)),header.subarray(29,41),header,plain));
    const result=new Uint8Array(HEADER+cipher.length);result.set(header);result.set(cipher,HEADER);return result;
  }finally{plain.fill(0);}
}
export async function openBackup(input,pass){
  if(!(input instanceof Uint8Array)||input.length<HEADER+16||input.length>MAX_BACKUP_BYTES)throw Error('Backup-Größe ungültig');
  const header=input.slice(0,HEADER);
  if(!MAGIC.every((v,i)=>header[i]===v)||header[8]!==VERSION||new DataView(header.buffer).getUint32(9)!==ITERATIONS||input.length>HEADER+MAX_PLAIN+16)throw Error('Backup-Format nicht unterstützt');
  let plain;
  try{plain=new Uint8Array(await decrypt(await kek(pass,header.subarray(13,29)),header.subarray(29),header,input.subarray(HEADER)));}
  catch{throw Error('Backup-Passphrase falsch oder Sicherung beschädigt');}
  try{return await validateBackupPayload(JSON.parse(dec.decode(plain)));}finally{plain.fill(0);}
}
export const backupSummary=p=>summarizeState(p.state);
