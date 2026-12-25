import {segments} from './trend.js';
const NS='http://www.w3.org/2000/svg',step=28,top=34,bottom=202,height=255;
const x=i=>(i+.5)*step,y=v=>bottom-(Number(v)-1)*(bottom-top)/4;
const elem=(n,attrs={},text)=>{const a=document.createElementNS(NS,n);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);if(text!==undefined)a.textContent=text;return a;};
const line=(x1,y1,x2,y2,cls)=>elem('line',{x1,y1,x2,y2,class:cls});
const label=(x,y,t,cls='chart-label')=>elem('text',{x,y,class:cls,'text-anchor':'middle'},t);
const fmt=v=>v.replace('.',',');
export function pointDetails(p,layers){
 const details=[];
 if(layers.actual&&p.actual){details.push('Ist · bestätigter Tageswert '+fmt(p.actual.value)+' ('+p.actual.model+')','Quell-ID: '+p.actual.source.id+' · Revision '+p.actual.source.revision);}
 if(layers.trend&&p.trend){const t=p.trend;details.push('Berechneter 7-Tage-Trend: '+fmt(t.value)+' · '+t.n+'/7 bestätigte Tage',t.model+' v'+t.version+' · '+t.from+' bis '+t.to,...t.sources.map(s=>s.date+' · '+fmt(s.value)+' · '+s.model+' · '+s.source.id+' / Revision '+s.source.revision));}
 return details;
}
export function renderChart(host,model,layers,open){
 const width=model.days.length*step,svg=elem('svg',{width,height,viewBox:'0 0 '+width+' '+height,role:'group','aria-label':'Drei Kalendermonate, Tagesbefinden und berechneter Trend'});
 svg.append(elem('title',{},'Dreimonatiger subjektiver Verlauf'));
 for(let i=1;i<=5;i++)svg.append(line(0,y(i),width,y(i),'chart-horizontal'));
 for(const i of model.weekBoundaries){svg.append(line(i*step,top,i*step,bottom,'chart-week'));svg.append(label(i*step,bottom+17,String(Number(model.days[i].slice(8)))));}
 for(const i of model.monthBoundaries){const edge=Math.max(.5,Math.min(width-.5,i*step));svg.append(line(edge,top,edge,bottom,'chart-month'));}
 for(const w of model.weeks)svg.append(label((w.start+w.end)*step/2,20,'KW '+w.week));
 for(const m of model.months){const text=new Intl.DateTimeFormat('de-DE',{month:'short',timeZone:'UTC'}).format(new Date(m.month+'-01T00:00:00Z'));svg.append(label((m.start+m.end)*step/2,bottom+40,text));}
 for(const key of ['actual','trend'])if(layers[key]){
  for(const run of segments(model.points,key))if(run.length>1)svg.append(elem('polyline',{points:run.map(p=>x(model.days.indexOf(p.date))+','+y(p[key].value)).join(' '),class:'chart-line chart-'+key}));
  for(const [i,p] of model.points.entries())if(p[key]){
   const point=p[key],group=elem('g',{class:'chart-point chart-'+key,role:'button',tabindex:'0','aria-label':p.date+' '+(key==='actual'?'Ist ':'Trend ')+fmt(point.value)});
   group.dataset.helpRef='cal-chart-point';
   group.append(elem('circle',{cx:x(i),cy:y(point.value),r:13,class:'chart-hit'}),elem('circle',{cx:x(i),cy:y(point.value),r:3,class:'chart-dot'+(key==='actual'&&point.model==='D022'?' chart-legacy':'')}));
   group.onclick=()=>open(p,group);group.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(p,group);}};svg.append(group);
  }
 }
 host.replaceChildren(svg);
}
