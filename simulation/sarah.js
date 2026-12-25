// SARAH R-M0 research engine. Parameters are supplied explicitly; no clinical defaults.
const keys=['A','B','C','L','k3','D','alpha4','alpha3','tau','K'];
// Anhydrous salt only: DailyMed, setid ac83ac72-b447-47df-b6ad-94537305b7b8.
export function levothyroxineAmount({massMicrograms,massBasis}) {
  if(massBasis!=='levothyroxine-sodium-anhydrous'||!Number.isFinite(massMicrograms)||massMicrograms<0) throw new Error('Expliziter wasserfreier Natriumsalz-Massenbezug erforderlich');
  return {micromoles:massMicrograms/798.86,molarMass:798.86,unit:'g/mol'};
}
export function simulateSarah({dataClass,parameters:p,initial,durationHours,stepHours=0.05,systemicInputs=[],oralDoses=[]}) {
  if(dataClass!=='synthetic') throw new Error('Nur synthetische Szenarien zulässig');
  if(!p||keys.some(k=>!Number.isFinite(p[k])||p[k]<0)||['L','k3','D','tau','K'].some(k=>p[k]===0)) throw new Error('Ungültiger Parametersatz');
  if(!Array.isArray(initial)||initial.length!==3||initial.some(v=>!Number.isFinite(v)||v<0)) throw new Error('Ungültiger Anfangszustand');
  if(!Number.isFinite(durationHours)||durationHours<=0||!Number.isFinite(stepHours)||stepHours<=0||Math.ceil(durationHours/stepHours)>100000) throw new Error('Ungültiger Zeitraum oder Schritt');
  if(!Array.isArray(systemicInputs)||systemicInputs.length>1000) throw new Error('Ungültige Eingangsintervalle');
  const inputs=systemicInputs.map(input=>{
    const {startHour,endHour,U4,U3,source}=input;
    if(![startHour,endHour,U4,U3].every(Number.isFinite)||startHour<0||endHour<=startHour||endHour>durationHours||U4<0||U3<0||typeof source!=='string'||!source.trim()) throw new Error('Systemischer Eingang benötigt Zeitraum, Flüsse und Quelle');
    return {startHour,endHour,U4,U3,source};
  });
  if(!Array.isArray(oralDoses)||oralDoses.length>1000) throw new Error('Ungültige Einnahmen');
  const doses=oralDoses.map(d=>{
    const {hour,bioavailability,absorptionRatePerHour,measurementScale,source}=d;
    const {micromoles}=levothyroxineAmount(d);
    if(![hour,bioavailability,absorptionRatePerHour,measurementScale].every(Number.isFinite)||hour<0||hour>durationHours||bioavailability<0||bioavailability>1||absorptionRatePerHour<=0||measurementScale<=0||typeof source!=='string'||!source.trim()) throw new Error('Aufnahme benötigt Zeitpunkt, F, Rate, Messskala und Quelle');
    return {hour,micromoles,bioavailability,absorptionRatePerHour,measurementScale,source,massBasis:d.massBasis,massMicrograms:d.massMicrograms};
  });
  const derivative=([y4,y3,z],u,time,activeDoses)=>{
    if([y4,y3,z].some(v=>!Number.isFinite(v)||v<0)) throw new Error('Numerisch ungültiger Zwischenschritt; kleineren Schritt verwenden');
    const drive=z/(p.K+z);
    // F applied once. Scale [(pmol/L)/micromol] is explicit, never inferred from dose.
    const oral=activeDoses.reduce((sum,d)=>sum+d.micromoles*d.bioavailability*d.absorptionRatePerHour*Math.exp(-d.absorptionRatePerHour*(time-d.hour))*d.measurementScale,0);
    return [p.A*drive+u[0]+oral-p.L*y4,p.B*drive+u[1]+p.C*y4-p.k3*y3,(p.D/(1+p.alpha4*y4+p.alpha3*y3)-z)/p.tau];
  };
  const add=(x,k,h)=>x.map((v,i)=>v+h*k[i]);
  let state=[...initial];
  const samples=[{hours:0,values:[...state]}];
  const boundaries=[...new Set([0,durationHours,...inputs.flatMap(i=>[i.startHour,i.endHour]),...doses.map(d=>d.hour)])].sort((a,b)=>a-b);
  let work=0;
  for(let segment=0;segment<boundaries.length-1;segment++) {
   const start=boundaries[segment],end=boundaries[segment+1];
   const active=inputs.filter(i=>i.startHour<=start&&i.endHour>start);
   const activeDoses=doses.filter(d=>d.hour<=start);
   const u=active.reduce((sum,i)=>[sum[0]+i.U4,sum[1]+i.U3],[0,0]);
   const count=Math.ceil((end-start)/stepHours);
   if((work+=count)>100000) throw new Error('Zu viele Integrationsschritte');
   for(let n=0;n<count;n++) {
    const time=start+n*stepHours,h=Math.min(stepHours,end-time);
    const a=derivative(state,u,time,activeDoses),b=derivative(add(state,a,h/2),u,time+h/2,activeDoses),c=derivative(add(state,b,h/2),u,time+h/2,activeDoses),d=derivative(add(state,c,h),u,time+h,activeDoses);
    state=state.map((v,i)=>v+h*(a[i]+2*b[i]+2*c[i]+d[i])/6);
    if(state.some(v=>!Number.isFinite(v)||v<0)) throw new Error('Numerisch ungültiger Verlauf; kleineren Schritt verwenden');
    samples.push({hours:n===count-1?end:start+(n+1)*stepHours,values:[...state]});
   }
  }
  const absorption=doses.map(d=>({...d,absorbedMicromoles:d.micromoles*d.bioavailability*(-Math.expm1(-d.absorptionRatePerHour*(durationHours-d.hour))),remainingAbsorbableMicromoles:d.micromoles*d.bioavailability*Math.exp(-d.absorptionRatePerHour*(durationHours-d.hour))}));
  return {model:'SARAH/R-M0',version:'0.1',dataClass,status:'unvalidated-research',inputMode:doses.length?'oral-first-order':inputs.length?'systemic-flows':'none',parameters:{...p},initial:[...initial],systemicInputs:inputs,oralDoses:absorption,durationHours,stepHours,channels:['FT4','FT3','TSH'],units:['pmol/L','pmol/L','mIU/L'],samples};
}

// Laboratory range comparison only; ranges are not treatment targets or diagnoses.
export function evaluateSarahRanges(result,ranges) {
  if(result.dataClass!=='synthetic'||result.status!=='unvalidated-research') throw new Error('Synthetisches Forschungsergebnis erforderlich');
  const evaluations=result.channels.map((analyte,i)=>{
    const r=ranges?.[analyte],value=result.samples.at(-1).values[i];
    if(!Number.isFinite(value)||!r||!Number.isFinite(r.lower)||!Number.isFinite(r.upper)||r.lower>=r.upper||r.unit!==result.units[i]||typeof r.source!=='string'||!r.source.trim()) return {analyte,status:'not-assessable'};
    return {analyte,value,unit:r.unit,source:r.source,lower:r.lower,upper:r.upper,status:value<r.lower?'below-range':value>r.upper?'above-range':'within-range'};
  });
  const tsh=evaluations.find(e=>e.analyte==='TSH');
  const t4=evaluations.find(e=>e.analyte==='FT4')?.status,t3=evaluations.find(e=>e.analyte==='FT3')?.status;
  if(tsh) {
    let pattern='discordant-or-other';
    if([tsh.status,t4,t3].some(s=>!s||s==='not-assessable')) pattern='not-assessable';
    else if(tsh.status==='above-range'&&t4==='below-range'&&t3!=='above-range') pattern='high-tsh-low-ft4';
    else if(tsh.status==='above-range'&&t4==='within-range'&&t3==='within-range') pattern='isolated-high-tsh';
    else if(tsh.status==='below-range'&&(t4==='above-range'||t3==='above-range')&&t4!=='below-range'&&t3!=='below-range') pattern='low-tsh-high-free-hormones';
    else if(tsh.status==='below-range'&&t4==='within-range'&&t3==='within-range') pattern='isolated-low-tsh';
    else if(tsh.status!=='above-range'&&t4==='below-range'&&t3!=='above-range') pattern='low-ft4-without-high-tsh';
    else if([tsh.status,t4,t3].every(s=>s==='within-range')) pattern='all-within-ranges';
    tsh.interpretation={kind:'simulated-biochemical-pattern',pattern,diagnosis:null,treatmentDecision:null,
      confirmation:'Simulation ersetzt keine unabhängigen Messungen oder klinische Beurteilung',
      sources:['https://doi.org/10.1159/000356507','https://doi.org/10.1159/000438750','https://doi.org/10.1159/000491388']};
  }
  return evaluations;
}

// Literature-based, non-therapeutic guidance. It never returns a diagnosis or dose.
// Thresholds are only applied when the caller supplies the laboratory value and context.
export function evaluateSarahClinicalGuidance({observations=[],treated=false,centralDysfunctionSuspected=false}={}) {
  if(!Array.isArray(observations)||observations.length===0) return {status:'not-assessable',rules:[],sources:[]};
  const parsed=observations.map(o=>{
    if(!o||typeof o.date!=='string'||Number.isNaN(Date.parse(o.date))) throw new Error('Beobachtung benötigt ein gültiges Datum');
    return {...o,dateMs:Date.parse(o.date)};
  }).sort((a,b)=>a.dateMs-b.dateMs);
  const latest=parsed.at(-1),rules=[];
  const add=(id,reason)=>rules.push({id,action:'clinician-review',reason});
  if(centralDysfunctionSuspected) add('CENTRAL-01','TSH nicht allein bewerten; fT4 und klinischer Kontext erforderlich');
  if(latest.tshStatus==='above-range'&&latest.ft4Status==='below-range') add('PRIMARY-01','Muster mit erhöhtem TSH und erniedrigtem fT4');
  if(latest.tshStatus==='above-range'&&latest.ft4Status==='within-range'&&latest.tshValue>=10&&parsed.some(o=>o!==latest&&o.tshValue>=10&&o.tshStatus==='above-range'&&latest.dateMs-o.dateMs>=90*86400000)) add('SUBCLINICAL-01','TSH mindestens 10 bei zwei Messungen mit etwa drei Monaten Abstand');
  if(latest.tshStatus==='above-range'&&latest.ft4Status==='within-range'&&latest.tshValue<10&&latest.symptoms===true&&latest.ageYears<65) add('SUBCLINICAL-02','Bei unter 65-Jährigen mit Beschwerden kann ein zeitlich begrenzter ärztlicher Therapieversuch besprochen werden');
  if(latest.tshStatus==='below-range') add('LOW-TSH-01','fT4/fT3 und Verlauf prüfen; keine automatische Dosisänderung');
  if(latest.biotin===true||latest.acuteIllness===true) add('QUALITY-01','Mögliche Messbeeinflussung oder akute Erkrankung; Befund nicht isoliert fortschreiben');
  if(treated&&parsed.length>1&&latest.dateMs-parsed[0].dateMs>=180*86400000) add('MONITOR-01','TSH-Verlauf regelmäßig kontrollieren; nach Stabilisierung mindestens jährlich');
  return {status:'non-therapeutic-guidance',rules,diagnosis:null,treatmentDecision:null,doseDecision:null,sources:['https://www.nice.org.uk/guidance/ng145/chapter/recommendations','https://www.thyroid.org/thyroid-hormone-treatment/']};
}
