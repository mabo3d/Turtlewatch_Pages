// Registration only. Clinical rule execution intentionally unavailable.
export const RULESET_VERSION='technical-1.0';
const rows=[['THY-01',['S1']],['THY-02',['S1']],['THY-03',['S1']],['THY-04',['S2']],['HASH-01',['S3','S4']],['INT-01',['S5']],['SEL-01',['S4']],['SEL-02',['S6']],['IRON-01',['S7']],['VIT-01',[]],['LIP-01',['S8']]];
export const CLINICAL_RULES=Object.freeze(rows.map(([ruleId,sourceIds])=>Object.freeze({ruleId,version:'draft-1.0',sourceIds:Object.freeze(sourceIds),status:'blocked-unvalidated',execution:false})));
