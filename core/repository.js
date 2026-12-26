import {emptyState,validateState,applyCommand,selectProfiles,selectProbes,selectHistory,selectEntities,entityHistory,applyBatch,MAX_DOCUMENT_BYTES,CHUNK_BYTES,migrateState,summarizeState,planDeletion,fromLegacy} from './repository-contracts.js';
import {makeRoot,openRoot,sealSnapshot,openSnapshot,sealChunk,openChunk,digestHex} from './repository-crypto.js';
import {sealBackup,openBackup,backupSummary,toBase64,fromBase64,MAX_DOCUMENT_TOTAL} from './backup.js';
import {readLegacyRecords} from './vault.js';
const NAME='turtlewatch-synthetic-v2';
// The unlocked key is kept only in memory for the current app session.
// Module changes reuse it; hiding/closing the app clears it in main.js.
let sharedSession=null;
const SHARED_KEY='__turtlewatchSharedRepository';
const currentShared=()=>sharedSession??globalThis[SHARED_KEY]??null;
const storeShared=value=>{sharedSession=value;globalThis[SHARED_KEY]=value;};
function notifySharedSession(state){
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(state?'turtlewatch-repository-unlocked':'turtlewatch-repository-locked'));
}
function openDb(){
  if(!globalThis.isSecureContext||!globalThis.crypto?.subtle||!globalThis.indexedDB)throw Error('Sicherer Kontext / lokaler Speicher nicht verfügbar');
  return new Promise((ok,fail)=>{
    const req=indexedDB.open(NAME,2);let blocked=false;
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('vault'))db.createObjectStore('vault');if(!db.objectStoreNames.contains('chunks'))db.createObjectStore('chunks');};
    req.onblocked=()=>{blocked=true;fail(Error('Repository durch anderen Tab blockiert'));};
    req.onerror=()=>fail(req.error);
    req.onsuccess=()=>{const db=req.result;if(blocked){db.close();return;}db.onversionchange=()=>db.close();ok(db);};
  });
}
async function tx(mode,fn,withChunks=false){
  const db=await openDb();
  try{return await new Promise((ok,fail)=>{
    const t=db.transaction(withChunks?['vault','chunks']:['vault'],mode),store=t.objectStore('vault');let value,error;
    t.oncomplete=()=>ok(value);t.onabort=()=>fail(error??t.error??Error('Transaktion abgebrochen'));t.onerror=()=>{};
    const reject=e=>{error=e;t.abort();};
    try{fn(store,x=>value=x,reject,withChunks?t.objectStore('chunks'):null);}catch(e){reject(e);}
  });}finally{db.close();}
}
const view=a=>new Uint8Array(a instanceof ArrayBuffer?a:a.buffer,a.byteOffset??0,a.byteLength);
function equalBytes(a,b){if(a==null||b==null||a.byteLength!==b.byteLength)return false;const x=view(a),y=view(b);return x.every((v,i)=>v===y[i]);}
const sameHeader=(a,b)=>a?.id===b?.id&&a?.format===b?.format&&a?.iterations===b?.iterations&&['salt','iv','wrapped'].every(k=>equalBytes(a?.[k],b?.[k]));
const sameSnapshot=(a,b)=>a?.revision===b?.revision&&['salt','iv','ciphertext'].every(k=>equalBytes(a?.[k],b?.[k]));
function sameStored(a,b){return !a&&!b||!!a&&!!b&&sameHeader(a.header,b.header)&&sameSnapshot(a.snapshot,b.snapshot);}
function get(){return tx('readonly',(s,done)=>{const r=s.get('state');r.onsuccess=()=>done(r.result);});}
export async function repositoryExists(){return Boolean(await get());}
export async function createRepository(pass){
  const id=crypto.randomUUID(),{root,header}=await makeRoot(pass,id);
  const snapshot=await sealSnapshot(root,id,emptyState());
  await tx('readwrite',(s,done,reject)=>{const r=s.get('state');r.onsuccess=()=>{if(r.result){reject(Error('Repository existiert bereits'));return;}s.add({header,snapshot},'state');done(true);};});
  storeShared({header,root,snapshot});notifySharedSession(true);
  return new Repository(header,root,snapshot);
}
export async function openRepository(pass){
  // Once the app has unlocked the repository, module switches reuse the
  // in-memory key. No module needs to ask for the passphrase again.
  const cached=currentShared();
  if(cached)return new Repository(cached.header,cached.root,cached.snapshot);
  const state=await get();if(!state)throw Error('Repository fehlt');
  const root=await openRoot(pass,state.header);validateState(await openSnapshot(root,state.header.id,state.snapshot));
  storeShared({header:state.header,root,snapshot:state.snapshot});notifySharedSession(true);
  return new Repository(state.header,root,state.snapshot);
}
export const sharedRepositoryAvailable=()=>Boolean(currentShared());
export const clearSharedRepository=()=>{sharedSession=null;delete globalThis[SHARED_KEY];notifySharedSession(false);};
// Build a replacement entirely before the single atomic activation transaction.
async function stageReplacement(state,documents,pass){
  validateState(state);const vaultId=crypto.randomUUID(),{root,header}=await makeRoot(pass,vaultId),chunks=[];
  const data=new Map(documents.map(d=>[d.id,d.data]));
  for(const doc of state.records.filter(r=>r.kind==='SourceDocument')){
    const raw=fromBase64(data.get(doc.id),doc.payload.byteLength);
    try{
      if(await digestHex(raw)!==doc.payload.digest)throw Error('Dokumentintegrität verletzt');
      for(let i=0;i<doc.payload.chunkIds.length;i++){
        const key=doc.payload.chunkIds[i];
        chunks.push([key,await sealChunk(root,vaultId,doc.id,key,i,raw.subarray(i*CHUNK_BYTES,(i+1)*CHUNK_BYTES))]);
      }
    }finally{raw.fill(0);}
  }
  const snapshot=await sealSnapshot(root,vaultId,state);return {root,header,snapshot,chunks};
}
async function activateReplacement(expected,staged,allowed=()=>true){
  await tx('readwrite',(s,done,reject,chunks)=>{
    const g=s.get('state');g.onsuccess=()=>{
      if(!allowed()||!sameStored(g.result,expected)){reject(Error('Restore abgebrochen oder Zielkonflikt'));return;}
      try{
        chunks.clear();for(const [id,value] of staged.chunks)chunks.add(value,id);
        s.put({header:staged.header,snapshot:staged.snapshot},'state');done(true);
      }catch(e){reject(e);}
    };
  },true);
  return new Repository(staged.header,staged.root,staged.snapshot);
}
export async function previewRestore(bytes,backupPass){
  if(!(bytes instanceof Uint8Array)||bytes.length>64*1024*1024)throw Error('Backup-Größe ungültig');
  let file=bytes.slice(),cancelled=false,busy=false;
  const expected=await get(),summary=backupSummary(await openBackup(file,backupPass));
  return {summary:{...summary,targetExists:!!expected,targetRevision:expected?.snapshot?.revision??null,mode:'replace',estimatedDocumentBytes:summary.documentBytes},
    cancel(){cancelled=true;file?.fill(0);file=null;},
    async restore({backupPass,newPass,currentPass,confirmation}){
      if(cancelled||busy||confirmation!=='WIEDERHERSTELLEN')throw Error('Restore nicht bestätigt oder abgebrochen');
      busy=true;
      try{
        // A damaged snapshot may be replaced if the current wrapped root
        // still authenticates. No password bypass and no silent overwrite.
        if(expected)await openRoot(currentPass,expected.header);
        const p=await openBackup(file,backupPass);
        const staged=await stageReplacement(p.state,p.documents,newPass);
        if(cancelled)throw Error('Restore abgebrochen');
        const result=await activateReplacement(expected,staged,()=>!cancelled);
        cancelled=true;file?.fill(0);file=null;return result;
      }finally{busy=false;}
    }};
}
export async function previewLegacyMigration(legacyPass){
  const expected=await get();
  if(expected)throw Error('Legacy-Migration nur in einen noch nicht initialisierten Ziel-Tresor möglich');
  const records=await readLegacyRecords(legacyPass),summary=summarizeState(fromLegacy(records));let cancelled=false,busy=false;
  // Do not keep legacy plaintext in a long-lived preview handle.
  const signature=await digestHex(new TextEncoder().encode(JSON.stringify(records)));
  return {summary:{...summary,legacyRevisions:records.length,legacyRetained:true},
    cancel(){cancelled=true;},
    async migrate({legacyPass,newPass,confirmation}){
      if(cancelled||busy||confirmation!=='MIGRIEREN')throw Error('Migration nicht bestätigt oder abgebrochen');
      busy=true;try{
        const fresh=await readLegacyRecords(legacyPass);
        if(await digestHex(new TextEncoder().encode(JSON.stringify(fresh)))!==signature)throw Error('Legacy-Quelle geändert; erneut prüfen');
        const staged=await stageReplacement(fromLegacy(fresh),[],newPass);
        const result=await activateReplacement(expected,staged,()=>!cancelled);cancelled=true;return result;
      }finally{busy=false;}
    }};
}
class Repository{
  #id;#root;#header;#seen;
  constructor(header,root,snapshot){this.#id=header.id;this.#root=root;this.#header=header;this.#seen=snapshot;}
  lock(){this.#root=null;this.#seen=null;this.#header=null;}
  #key(){if(!this.#root)throw Error('Repository gesperrt');return this.#root;}
  async #read(){
    const root=this.#key(),current=await get();
    if(!sameHeader(current?.header,this.#header))throw Error('Repository-Header geändert');
    const state=validateState(await openSnapshot(root,this.#id,current.snapshot));this.#key();
    if(state.revision<this.#seen.revision||(state.revision===this.#seen.revision&&!sameSnapshot(current.snapshot,this.#seen)))throw Error('Repository-Rollback oder Austausch erkannt');
    this.#seen=current.snapshot;
    const shared=currentShared();if(shared?.root===this.#root)shared.snapshot=current.snapshot;
    return {current,state};
  }
  async deletionTargets(){
    const {state}=await this.#read(),latest=new Map();
    for(const r of state.records)latest.set(r.id,r);
    return [...latest.values()].map(({id,subjectId,kind,dataClass,revision,payload})=>({id,subjectId,kind,dataClass,revision,label:kind==='Profile'?payload.label:kind==='SourceDocument'?payload.name:kind}));
  }
  async summary(){return summarizeState((await this.#read()).state);}
  async backup(pass){
    const {state,current}=await this.#read(),summary=summarizeState(state);
    if(summary.documentBytes>MAX_DOCUMENT_TOTAL)throw Error('Gesamtdokumentumfang überschreitet Backup-Testlimit');
    const documents=[];
    for(const doc of state.records.filter(r=>r.kind==='SourceDocument')){
      const result=await this.readDocument(doc.subjectId,doc.id);
      try{documents.push({id:doc.id,data:toBase64(result.bytes)});}finally{result.bytes.fill(0);}
    }
    const last=await this.#read();
    if(!sameStored(current,last.current))throw Error('Datenbestand geändert; Backup erneut starten');
    const encrypted=await sealBackup({version:1,environment:'synthetic',state,documents},pass);
    this.#key();return encrypted;
  }
  async migrateSchema(confirmation,expectedRevision){
    if(confirmation!=='MIGRIEREN')throw Error('Migration nicht bestätigt');
    const {current,state}=await this.#read();
    if(state.revision!==expectedRevision)throw Error('Repository-Revisionskonflikt');
    if(state.schemaVersion===2)return summarizeState(state);
    const next=migrateState(state);await this.#persist(current,next,[]);return summarizeState(next);
  }
  async previewDeletion(request){
    request=structuredClone(request);const {state,current}=await this.#read(),plan=planDeletion(state,request);let cancelled=false,busy=false;
    const summary=structuredClone(plan.summary);
    return {summary,cancel(){cancelled=true;},execute:async confirmation=>{
      if(cancelled||busy||confirmation!=='LÖSCHEN')throw Error('Löschung nicht bestätigt oder abgebrochen');
      busy=true;
      try{
        this.#key();const fresh=await this.#read();
        if(!sameStored(fresh.current,current))throw Error('Datenbestand geändert; Löschvorschau erneut öffnen');
        if(request.type==='reset'){
          await tx('readwrite',(s,done,reject,chunks)=>{const g=s.get('state');g.onsuccess=()=>{
            if(cancelled||!this.#root||!sameStored(g.result,current)){reject(Error('Reset abgebrochen oder Zielkonflikt'));return;}
            s.clear();chunks.clear();done(true);
          };},true);this.lock();
        }else {
          for(const id of plan.preservedSourceIds??[]){const d=await this.readDocument(request.subjectId,id);d.bytes.fill(0);}
          await this.#persist(current,plan.next,[],plan.chunks,()=>!cancelled);
        }
        cancelled=true;return summary;
      }finally{busy=false;}
    }};
  }
  async revision(){return (await this.#read()).state.revision;}
  async profiles(){return selectProfiles((await this.#read()).state);}
  async probes(subjectId,dataClass){return selectProbes((await this.#read()).state,subjectId,dataClass);}
  async history(subjectId,dataClass,entityId){return selectHistory((await this.#read()).state,subjectId,dataClass,entityId);}
  async entities(subjectId,dataClass,kind){return selectEntities((await this.#read()).state,subjectId,dataClass,kind);}
  async entityHistory(subjectId,dataClass,entityId){return entityHistory((await this.#read()).state,subjectId,dataClass,entityId);}
  async commit(command,expectedRepositoryRevision){
    return (await this.commitBatch([command],expectedRepositoryRevision))[0];
  }
  async commitBatch(commands,expectedRepositoryRevision){
    if(!Array.isArray(commands)||commands.some(c=>c?.type==='createDocument'))throw Error('Dokumente nur über addDocument speichern');
    const {current,state}=await this.#read();
    if(state.revision!==expectedRepositoryRevision)throw Error('Repository-Revisionskonflikt');
    const {state:next,records}=applyBatch(state,commands);
    await this.#persist(current,next,[]);
    return structuredClone(records);
  }
  async addDocument(subjectId,{name,mimeType,bytes},expectedRepositoryRevision){
    return (await this.addDocumentBatch(subjectId,{name,mimeType,bytes},expectedRepositoryRevision,()=>[]))[0];
  }
  async addDocumentBatch(subjectId,{name,mimeType,bytes},expectedRepositoryRevision,buildCommands){
    const root=this.#key(),{current,state}=await this.#read();
    if(state.revision!==expectedRepositoryRevision)throw Error('Repository-Revisionskonflikt');
    if(!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>MAX_DOCUMENT_BYTES)throw Error('Dokumentgröße nicht unterstützt');
    const data=bytes.slice(),documentId=crypto.randomUUID(),chunkIds=[],chunks=[];
    try{
      const digest=await digestHex(data);
      for(let offset=0,index=0;offset<data.length;offset+=CHUNK_BYTES,index++){
        this.#key();
        const chunkId=crypto.randomUUID();chunkIds.push(chunkId);
        chunks.push([chunkId,await sealChunk(root,this.#id,documentId,chunkId,index,data.subarray(offset,offset+CHUNK_BYTES))]);
      }
      const {state:next,record}=applyCommand(state,{type:'createDocument',subjectId,documentId,manifest:{name,mimeType,byteLength:data.length,chunkIds,digest}});
      const commands=buildCommands(structuredClone(record));
      if(!Array.isArray(commands)||commands.some(c=>c?.type!=='createEntity'||c.subjectId!==subjectId||c.dataClass!=='synthetic'))throw Error('Ungültige Dokument-Batch-Aufträge');
      const batch=commands.length?applyBatch(next,commands):{state:next,records:[]};
      await this.#persist(current,batch.state,chunks);
      return structuredClone([record,...batch.records]);
    }finally{data.fill(0);}
  }
  async readDocument(subjectId,documentId){
    const root=this.#key(),{state}=await this.#read();
    const doc=selectEntities(state,subjectId,'synthetic','SourceDocument').find(r=>r.id===documentId);
    if(!doc)throw Error('Dokument nicht vorhanden');
    const m=doc.payload,data=new Uint8Array(m.byteLength);
    try{
      for(let i=0;i<m.chunkIds.length;i++){
        this.#key();const id=m.chunkIds[i];
        const stored=await tx('readonly',(_s,done,_reject,chunks)=>{const r=chunks.get(id);r.onsuccess=()=>done(r.result);},true);
        const length=Math.min(CHUNK_BYTES,m.byteLength-i*CHUNK_BYTES);
        const chunk=await openChunk(root,this.#id,doc.id,id,i,length,stored);
        data.set(chunk,i*CHUNK_BYTES);chunk.fill(0);
      }
      if(await digestHex(data)!==m.digest)throw Error('Dokumentintegrität verletzt');
      this.#key();return {document:doc,bytes:data};
    }catch(e){data.fill(0);throw e;}
  }
  async #persist(current,next,chunks,removeChunks=[],allowed=()=>true){
    const root=this.#key(),snapshot=await sealSnapshot(root,this.#id,next);this.#key();
    await tx('readwrite',(s,done,reject,chunkStore)=>{const r=s.get('state');r.onsuccess=()=>{
      const v=r.result;
      if(!allowed()||!this.#root||!sameHeader(v?.header,current.header)||!sameSnapshot(v?.snapshot,current.snapshot)){
        reject(Error('Repository gesperrt oder Revisionskonflikt'));return;
      }
      try{for(const id of removeChunks)chunkStore.delete(id);for(const [id,chunk] of chunks)chunkStore.add(chunk,id);
        s.put({header:v.header,snapshot},'state');done(true);
      }catch(e){reject(e);}
    };},true);
    if(this.#root&&(!this.#seen||snapshot.revision>this.#seen.revision))this.#seen=snapshot;
    const shared=currentShared();if(shared?.root===this.#root)shared.snapshot=snapshot;
  }
}
