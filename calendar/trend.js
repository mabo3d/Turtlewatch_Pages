// D031: descriptive technical smoothing, not a medical model or forecast.
import {plusDays,weekNumber,moveDate} from './model.js';
import {summaryCurrent} from '../daily/daily.js';
import {confirmationCurrent,validValue} from '../daily/weighted.js';
import {validDay} from '../treatment/contracts.js';
export const TREND_MODEL='TW-TREND-7D',TREND_VERSION='1.0',MIN_DAYS=4;
const utc=d=>Date.parse(d+'T00:00:00Z');
const daysBetween=(a,b)=>(utc(b)-utc(a))/86400000;
export function threeMonths(selected){
 if(!validDay(selected))throw Error('Ungültiger Monat');
 const first=selected.slice(0,7)+'-01',start=moveDate(moveDate(first,'month',-1),'month',-1),end=moveDate(first,'month',1);
 const length=daysBetween(start,end),days=Array.from({length},(_,i)=>plusDays(start,i)),months=[],weeks=[];
 for(let i=0;i<length;i++){
  const d=days[i],month=d.slice(0,7),w=weekNumber(d);
  if(!months.length||months.at(-1).month!==month)months.push({month,start:i,end:i+1});else months.at(-1).end=i+1;
  if(!weeks.length||weeks.at(-1).year!==w.year||weeks.at(-1).week!==w.week)weeks.push({...w,start:i,end:i+1});else weeks.at(-1).end=i+1;
 }
 const monthBoundaries=[...months.map(m=>m.start),length];
 return {start,end,days,months,weeks,monthBoundaries,weekBoundaries:weeks.map(w=>w.start).filter(i=>i>0&&!monthBoundaries.includes(i))};
}
const ref=r=>({id:r.id,revision:r.revision});
export function currentDayValue(m,day,today){
 if(day>today)return null;
 const r=m.weighted?.confirmations.find(x=>x.payload.date===day);
 if(r)return confirmationCurrent(r,m.weighted,m.symptoms)&&validValue(r.payload.value)?{date:day,value:r.payload.value,model:'D024',source:ref(r)}:null;
 const old=m.daily.summaries.find(x=>x.payload.input.date===day);
 return old&&summaryCurrent(old,m.daily.observations)?{date:day,value:old.payload.input.mood.toFixed(2),model:'D022',source:ref(old)}:null;
}
export function trendAt(date,today,get){
 if(!validDay(date)||!validDay(today)||date>today)return null;
 const from=plusDays(date,-6),sources=[];
 for(let i=0;i<7;i++){const day=plusDays(from,i),r=get(day);if(r&&r.date===day&&validValue(r.value))sources.push(r);}
 if(sources.length<MIN_DAYS)return null;
 const sum=sources.reduce((a,r)=>a+Number(r.value.replace('.','')),0),n=sources.length;
 const cents=Math.floor((2*sum+n)/(2*n));
 return {date,from,to:date,n,value:(cents/100).toFixed(2),sources,model:TREND_MODEL,version:TREND_VERSION};
}
export function buildTrend(m,selected,today){
 const period=threeMonths(selected),lookup=new Map();
 for(let i=-6;i<period.days.length;i++){const d=plusDays(period.start,i);lookup.set(d,currentDayValue(m,d,today));}
 return {...period,points:period.days.map(date=>({date,actual:lookup.get(date),trend:trendAt(date,today,d=>lookup.get(d))}))};
}
// Break whenever there is a gap: no line interpolates a missing value.
export function segments(points,key){const out=[];let run=[];for(const p of points){if(p[key])run.push(p);else if(run.length){out.push(run);run=[];}}if(run.length)out.push(run);return out;}
