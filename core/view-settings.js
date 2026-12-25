// Versioned, profile-local presentation settings only; no medical parameters.
export const SETTINGS_SCHEMA=1;
export const DEFAULT_PREFERENCES=Object.freeze({
 tableDensity:'comfortable',reviewLayout:'auto',archiveHistory:true,archiveSources:true,archiveEvidence:true
});
const keys=Object.keys(DEFAULT_PREFERENCES).sort().join(',');
export function validatePreferences(p){
 if(!p||Object.getPrototypeOf(p)!==Object.prototype||Object.keys(p).sort().join(',')!==keys||
 !['comfortable','compact'].includes(p.tableDensity)||!['auto','stacked'].includes(p.reviewLayout)||
 !['archiveHistory','archiveSources','archiveEvidence'].every(k=>typeof p[k]==='boolean'))throw Error('Ungültige Ansichtseinstellungen');
 return structuredClone(p);
}
export function validateViewSettings(r,prior){
 if(r.kind!=='ViewSettings')return;
 // Older unversioned generic test records are retained, never interpreted as preferences.
 if(r.payload.settingsSchema===undefined){
  if(prior.some(x=>x.id===r.id&&x.payload.settingsSchema!==undefined))throw Error('Versionierte Einstellungen erforderlich');
  return;
 }
 const p=r.payload;
 if(p.settingsSchema!==SETTINGS_SCHEMA||Object.keys(p).sort().join(',')!=='preferences,settingsSchema,subjectId'||p.subjectId!==r.subjectId||r.dataClass!=='synthetic'||r.sourceRefs.length)throw Error('Ungültiger Einstellungsvertrag');
 validatePreferences(p.preferences);
 if(prior.some(x=>x.kind==='ViewSettings'&&x.subjectId===r.subjectId&&x.payload.settingsSchema===SETTINGS_SCHEMA&&x.id!==r.id))throw Error('Ansichtseinstellungen bereits vorhanden');
 if(r.revision>1&&!prior.some(x=>x.id===r.id&&x.revision===r.previousRevision&&x.payload.settingsSchema===SETTINGS_SCHEMA))throw Error('Ungültige Einstellungsrevision');
}
export async function readPreferences(session,subjectId){
 if(!(await session.profiles()).some(p=>p.id===subjectId))throw Error('Fiktives Profil nicht vorhanden');
 const records=await session.entities(subjectId,'synthetic','ViewSettings');
 const r=records.find(x=>x.payload.settingsSchema===SETTINGS_SCHEMA);
 return {record:r??null,preferences:r?validatePreferences(r.payload.preferences):structuredClone(DEFAULT_PREFERENCES)};
}
export async function savePreferences(session,subjectId,preferences,expectedRepositoryRevision,expectedRecord){
 const p=validatePreferences(preferences);
 if(await session.revision()!==expectedRepositoryRevision)throw Error('Repository-Revisionskonflikt');
 const current=await readPreferences(session,subjectId);
 if((current.record?.id??null)!==(expectedRecord?.id??null)||(current.record?.revision??null)!==(expectedRecord?.revision??null))throw Error('Einstellungsrevision geändert; Profil erneut öffnen');
 if(current.record&&Object.keys(p).every(k=>p[k]===current.preferences[k]))return current.record;
 const cmd={type:current.record?'reviseEntity':'createEntity',kind:'ViewSettings',subjectId,dataClass:'synthetic',payload:{settingsSchema:SETTINGS_SCHEMA,subjectId,preferences:p},sourceRefs:[]};
 if(current.record)Object.assign(cmd,{id:current.record.id,expectedEntityRevision:current.record.revision});
 return session.commit(cmd,expectedRepositoryRevision);
}
