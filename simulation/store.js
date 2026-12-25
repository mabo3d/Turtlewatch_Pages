import {simulateSarah,evaluateSarahRanges} from './sarah.js';
import {digestHex} from '../core/repository-crypto.js';
export const ENGINE_VERSION='SARAH-R-M0/RK4-1';
const fingerprint=async input=>digestHex(new TextEncoder().encode(JSON.stringify(input)));
export async function buildSimulation(input,label){
 input=structuredClone(input);
 if(typeof label!=='string'||!label.trim()||label.length>100)throw Error('Szenariobezeichnung erforderlich');
 if(input.dataClass!=='synthetic')throw Error('Nur synthetische Eingaben');
 const {ranges,...scenario}=input;
 const result=simulateSarah(scenario),evaluations=evaluateSarahRanges(result,ranges);
 const computedSamples=result.samples.length,stride=Math.max(1,Math.ceil((computedSamples-1)/240));
 result.samples=result.samples.filter((_,i)=>i%stride===0||i===computedSamples-1);
 return {simulationSchema:1,label,engineVersion:ENGINE_VERSION,origin:'synthetic',createdAt:new Date().toISOString(),input,inputHash:await fingerprint(input),result,evaluations,computedSamples,displayStride:stride,uncertainty:'not-quantified'};
}
export async function saveSimulation(repository,subjectId,run,revision){
 if(await fingerprint(run.input)!==run.inputHash)throw Error('Szenario nach Berechnung geändert');
 return repository.commit({type:'createEntity',kind:'SimulationScenario',subjectId,dataClass:'simulation',payload:run,sourceRefs:[]},revision);
}
export async function readSimulations(repository,subjectId){
 return (await repository.entities(subjectId,'simulation','SimulationScenario')).filter(r=>r.payload.simulationSchema===1);
}
export function validateSimulationEntity(record){
 if(record.payload?.simulationSchema===undefined)return;
 const p=record.payload;
 if(record.kind!=='SimulationScenario'||record.dataClass!=='simulation'||record.revision!==1||record.sourceRefs.length||p.simulationSchema!==1||p.origin!=='synthetic'||p.input?.dataClass!=='synthetic'||p.result?.dataClass!=='synthetic'||p.result?.status!=='unvalidated-research'||typeof p.label!=='string'||!p.label.trim()||p.label.length>100||!/^[a-f0-9]{64}$/.test(p.inputHash)||typeof p.engineVersion!=='string'||!p.engineVersion||!Number.isFinite(Date.parse(p.createdAt))||p.uncertainty!=='not-quantified'||!Number.isSafeInteger(p.computedSamples)||p.computedSamples<2||!Number.isSafeInteger(p.displayStride)||p.displayStride<1||!Array.isArray(p.result.samples)||p.result.samples.length<2||p.result.samples.length>242||!Array.isArray(p.evaluations))throw Error('Ungültiger Simulationssnapshot');
 if(p.result.samples.some((s,i,a)=>!Number.isFinite(s.hours)||s.hours<0||(i&&s.hours<=a[i-1].hours)||!Array.isArray(s.values)||s.values.length!==3||s.values.some(v=>!Number.isFinite(v)||v<0)))throw Error('Ungültige Simulationswerte');
}
