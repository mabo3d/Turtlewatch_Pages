// Technical starter vocabulary from specification §18.5. No clinical rules,
// reference ranges, external codes or approved unit conversions.
export const CATALOG_VERSION='1.0.0-technical';
const rows=[
 ['TSH','TSH','Schilddrüse',['TSH basal','TSH-basal','Thyreoidea-stimulierendes Hormon']],
 ['FT3','Freies T3','Schilddrüse',['fT3','freies T3','free T3']],['FT4','Freies T4','Schilddrüse',['fT4','freies T4','free T4']],
 ['T3','Gesamt-T3','Schilddrüse',['T3','Gesamt T3','total T3']],['T4','Gesamt-T4','Schilddrüse',['T4','Gesamt T4','total T4']],
 ['TPO_AB','TPO-Antikörper','Antikörper',['TPO-AK','TPO AK','Anti-TPO']],['TG_AB','Thyreoglobulin-Antikörper','Antikörper',['TG-AK','Tg AK','Anti-Tg']],['TRAK','TRAK','Antikörper',['TSH-Rezeptor-AK']],
 ['FERRITIN','Ferritin','Eisen',[]],['FE','Eisen','Eisen',[]],['TRANSFERRIN','Transferrin','Eisen',[]],['TSAT','Transferrinsättigung','Eisen',[]],
 ['VITD','25-OH-Vitamin D','Vitamine / Spurenelemente',['25 OH Vitamin D']],['B12','Vitamin B12','Vitamine / Spurenelemente',['B12']],['FOLATE','Folsäure','Vitamine / Spurenelemente',['Folat']],['SELEN','Selen','Vitamine / Spurenelemente',[]],['ZINC','Zink','Vitamine / Spurenelemente',[]],
 ['HGB','Hämoglobin','Blutbild',['Haemoglobin','Hb','HGB']],['HCT','Hämatokrit','Blutbild',['HKT','HCT']],['RBC','Erythrozyten','Blutbild',['RBC']],['WBC','Leukozyten','Blutbild',['WBC']],['MCV','MCV','Blutbild',[]],['MCH','MCH','Blutbild',[]],['PLT','Thrombozyten','Blutbild',['PLT']],
 ['CRP','CRP','Entzündung',[]],['BSG','BSG','Entzündung',['Blutsenkung']],
 ['CREAT','Kreatinin','Niere / Leber',['Creatinin']],['EGFR','eGFR','Niere / Leber',[]],['UREA','Harnstoff','Niere / Leber',[]],['AST','GOT','Niere / Leber',['AST']],['ALT','GPT','Niere / Leber',['ALT']],['GGT','GGT','Niere / Leber',['Gamma-GT']],['BILI','Bilirubin','Niere / Leber',[]],
 ['GLU','Glukose','Stoffwechsel',['Glucose']],['HBA1C','HbA1c','Stoffwechsel',[]],['LDL','LDL-Cholesterin','Stoffwechsel',['LDL']],['HDL','HDL-Cholesterin','Stoffwechsel',['HDL']],['TG','Triglyceride','Stoffwechsel',[]],['CHOL','Gesamtcholesterin','Stoffwechsel',['Cholesterin']],
 ['NA','Natrium','Elektrolyte',[]],['K','Kalium','Elektrolyte',[]],['MG','Magnesium','Elektrolyte',[]],['CA','Calcium','Elektrolyte',['Kalzium']]
];
export const foldLabel=v=>String(v??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export const BASE_CATALOG=Object.freeze(rows.map(([analyteId,displayName,category,aliases])=>Object.freeze({analyteId,displayName,categories:Object.freeze([category]),aliases:Object.freeze([...new Set([displayName,...aliases])]),version:CATALOG_VERSION,status:'technical-unvalidated',unitMappings:Object.freeze([]),material:null,method:null})));
export function catalogMatches(raw,local=[]){const key=foldLabel(raw);if(!key)return [];return [...BASE_CATALOG,...local].filter(d=>d.aliases.some(a=>foldLabel(a)===key));}
export function lookupDefinition(id,local=[]){return [...BASE_CATALOG,...local].find(d=>d.analyteId===id)??null;}
export function createLocalDefinition({displayName,aliases=[],category='Weitere'}){
 const name=String(displayName??'').trim();if(!name||name.length>120||!Array.isArray(aliases)||aliases.length>20||aliases.some(x=>typeof x!=='string'||!x.trim()||x.length>120)||typeof category!=='string'||!category.trim()||category.length>80)throw Error('Ungültige lokale Parameterdefinition');
 return {analyteId:'CUSTOM:'+crypto.randomUUID(),displayName:name,categories:[category],aliases:[...new Set([name,...aliases.map(x=>x.trim())])],version:'1',status:'local-unvalidated',unitMappings:[],material:null,method:null};
}
export function unknownId(raw){const label=String(raw).normalize('NFKC').trim();if(!label||label.length>120)throw Error('Unbekannter Parameter benötigt Originalbezeichnung');return 'UNKNOWN:'+label;}
