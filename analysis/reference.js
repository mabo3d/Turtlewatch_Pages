// Mathematical set relations only. Never choose a medical threshold.
export const COMPARATORS=Object.freeze(['EQ','LT','LTE','GT','GTE']);
const finite=Number.isFinite;
export function validReference(r){
 if(!r||r.applicable!==true||typeof r.source!=='string'||!r.source.trim())return false;
 const l=r.lower,u=r.upper;
 if(l===null&&u===null||l!==null&&(!finite(l)||typeof r.lowerInclusive!=='boolean')||u!==null&&(!finite(u)||typeof r.upperInclusive!=='boolean'))return false;
 return l===null||u===null||l<u||l===u&&r.lowerInclusive&&r.upperInclusive;
}
export function referenceStatus(o){
 if(o.reviewStatus==='conflict')return 'CONFLICT';
 if(o.value===null)return 'MISSING';
 if(!finite(o.value)||!COMPARATORS.includes(o.comparator)||o.unitStatus!=='verified'||!o.unit||o.identityVerified!==true||!validReference(o.reference))return 'UNKNOWN';
 const r=o.reference,v=o.value,c=o.comparator;
 const low=['EQ','GT','GTE'].includes(c)?v:-Infinity,high=['EQ','LT','LTE'].includes(c)?v:Infinity;
 const li=['EQ','GTE'].includes(c),hi=['EQ','LTE'].includes(c);
 if(r.lower!==null&&(high<r.lower||high===r.lower&&(!hi||!r.lowerInclusive)))return 'BELOW_REFERENCE';
 if(r.upper!==null&&(low>r.upper||low===r.upper&&(!li||!r.upperInclusive)))return 'ABOVE_REFERENCE';
 const withinLow=r.lower===null||low>r.lower||low===r.lower&&(!li||r.lowerInclusive);
 const withinHigh=r.upper===null||high<r.upper||high===r.upper&&(!hi||r.upperInclusive);
 return withinLow&&withinHigh?'WITHIN_REFERENCE':'INDETERMINATE';
}
export function distanceToReference(o,status){
 if(o.comparator!=='EQ')return null;
 const n=status==='BELOW_REFERENCE'?o.value-o.reference.lower:status==='ABOVE_REFERENCE'?o.value-o.reference.upper:status==='WITHIN_REFERENCE'?0:null;
 return finite(n)?n:null;
}
