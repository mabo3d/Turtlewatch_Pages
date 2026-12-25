// Technical recurrence only. No clinical guidance or inferred intake.
export function validCycle(c,validDay,dose){
 if(c===null)return true;
 return c&&Object.keys(c).sort().join(',')==='anchor,days,slots'&&validDay(c.anchor)&&Number.isInteger(c.days)&&c.days>=1&&c.days<=366&&Array.isArray(c.slots)&&c.slots.length>0&&c.slots.length<=100&&c.slots.every(s=>s&&Object.keys(s).sort().join(',')==='amount,day,time,unit'&&Number.isInteger(s.day)&&s.day>=1&&s.day<=c.days&&(s.time===null||typeof s.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time))&&(s.amount===null&&s.unit===''||dose(s.amount,s.unit)&&typeof s.unit==='string'&&s.unit.trim()&&s.unit.length<=80))&&new Set(c.slots.map(s=>s.day+'|'+s.time)).size===c.slots.length;
}
export function cycleDay(c,date){
 if(!c||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const n=(Date.parse(date+'T00:00:00Z')-Date.parse(c.anchor+'T00:00:00Z'))/86400000;
 if(!Number.isInteger(n)||n<0)return null;
 const day=n%c.days+1;return {day,slots:c.slots.filter(s=>s.day===day)};
}
export function parseCycle(anchor,days,rows){
 if(!anchor&&!days&&!rows.trim())return null;
 if(!anchor||!/^\d+$/.test(days)||!rows.trim())throw Error('Zyklusanker, Länge und mindestens eine Zeile angeben');
 return {anchor,days:Number(days),slots:rows.trim().split(/\r?\n/).map(line=>{
  const parts=line.split(';').map(s=>s.trim());if(parts.length!==4||!/^\d+$/.test(parts[0]))throw Error('Zykluszeile: Tag;Uhrzeit;Menge;Einheit');
  return {day:Number(parts[0]),time:parts[1]||null,amount:parts[2].replace(',','.')||null,unit:parts[3]};
 })};
}
export function cycleText(c){return c?c.slots.map(s=>[s.day,s.time??'',s.amount??'',s.unit].join(';')).join('\n'):'';}
