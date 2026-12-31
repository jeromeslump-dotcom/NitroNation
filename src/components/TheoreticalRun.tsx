import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Car, Run } from '../lib/supabase';
import { Activity, Gauge, Timer, Calculator, Flag, AlertTriangle } from 'lucide-react';
import { simulateMile, type MileSimulation } from '../lib/mileSimulator';

interface Props { car: Car | null; runs: Run[] }
const panel="bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const field="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const fmt=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toFixed(d).replace('.',',');
const key=(id:string)=>'nitronation-mile-calibration-'+id;

function inferRollingDiameter(car:Car,run:Run|null):{diameter:number|null;samples:number[];method:'reference'|'shifts'|null} {
  if(!run)return {diameter:null,samples:[],method:null};
  const snapshot=run.car_snapshot as (Partial<Car>&{final_drive?:number;ratios?:number[];reference_speed_1st_kmh?:number|null;max_ecu_rpm?:number|null})|undefined;
  const limiterRpm=Number(snapshot?.max_ecu_rpm??car.max_ecu_rpm);
  const referenceSpeed=Number(snapshot?.reference_speed_1st_kmh??car.reference_speed_1st_kmh);
  // Vitesse en 1re au rupteur avec RB=5.000 et RF=5.000 : rapport total = 25.
  if(Number.isFinite(referenceSpeed)&&referenceSpeed>0&&Number.isFinite(limiterRpm)&&limiterRpm>0){
    const diameter=(referenceSpeed/3.6*60*25)/(limiterRpm*Math.PI*0.0254);
    if(Number.isFinite(diameter)&&diameter>0)return {diameter,samples:[diameter],method:'reference'};
  }
  // Secours pour les anciens profils sans vitesse 5/5 ou régime rupteur exploitable.
  const rf=Number(snapshot?.final_drive??car.final_drive);
  const ratios=(snapshot?.ratios??car.ratios??[]).map(Number);
  const shifts=(run.shifts??[]) as Array<{gear?:number;speed_kmh?:number;rpm?:number}>;
  const samples=shifts.map(shift=>{
    const gear=Number(shift.gear),speed=Number(shift.speed_kmh),rpm=Number(shift.rpm),ratio=ratios[gear-1];
    if(!Number.isInteger(gear)||gear<1||gear>ratios.length||!Number.isFinite(rf)||rf<=0||
      !Number.isFinite(speed)||speed<=0||!Number.isFinite(rpm)||rpm<=0||
      !Number.isFinite(ratio)||ratio<=0)return null;
    return (speed/3.6*60*rf*ratio)/(rpm*Math.PI*0.0254);
  }).filter((value):value is number=>value!==null&&Number.isFinite(value)&&value>0);
  if(samples.length<2)return {diameter:null,samples,method:null};
  const sorted=[...samples].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  const median=sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
  return {diameter:median,samples,method:'shifts'};
}

export default function TheoreticalRun({car,runs}:Props){
  const realRuns=useMemo(()=>car?runs.filter(r=>r.car_id===car.id&&r.final_time_s!=null&&Number(r.final_time_s)>0).sort((a,b)=>new Date(b.created_at??0).getTime()-new Date(a.created_at??0).getTime()):[],[car,runs]);
  const [calibrationRunId,setCalibrationRunId]=useState('');
  const [loadedCarId,setLoadedCarId]=useState<string|null>(null);
  useEffect(()=>{
    if(!car){setCalibrationRunId('');setLoadedCarId(null);return;}
    try{setCalibrationRunId(localStorage.getItem(key(car.id))??'');}catch{setCalibrationRunId('');}
    setLoadedCarId(car.id);
  },[car?.id]);
  useEffect(()=>{if(car&&loadedCarId===car.id)try{localStorage.setItem(key(car.id),calibrationRunId);}catch{}},[car?.id,loadedCarId,calibrationRunId]);
  const selectedRun=realRuns.find(r=>r.id===calibrationRunId)??realRuns[0]??null;
  const snapshot=selectedRun?.car_snapshot as (Partial<Car>&{mass_kg?:number|null;grip_rating?:number|null})|undefined;
  const rollingDiameter=useMemo(()=>inferRollingDiameter(car,selectedRun),[car,selectedRun?.id]);
  const effectiveWheelDiameter=rollingDiameter.diameter??undefined;
  const calibration=useMemo(()=>{
    if(!car||!selectedRun||!Number.isFinite(Number(selectedRun.final_time_s))||Number(selectedRun.final_time_s)<=0)
      return {coefficient:1,error:'Sélectionne un run avec un temps au mile valide.',baseTime:null as number|null};
    const calibrationCar={...car,...snapshot,mass_kg:snapshot?.mass_kg??car.mass_kg,grip_rating:snapshot?.grip_rating??car.grip_rating} as Car;
    const target=Number(selectedRun.final_time_s);
    try{
      const lowResult=simulateMile(calibrationCar,selectedRun.launch_rpm,0.02,effectiveWheelDiameter);
      const highResult=simulateMile(calibrationCar,selectedRun.launch_rpm,3,effectiveWheelDiameter);
      if(!(lowResult.theoreticalTimeS>=target&&highResult.theoreticalTimeS<=target))
        return {coefficient:1,error:'Le temps réel est hors de la plage de calibration (coefficient 0,02 à 3).',baseTime:simulateMile(calibrationCar,selectedRun.launch_rpm,1,effectiveWheelDiameter).theoreticalTimeS};
      let low=0.02,high=3,best=1;
      for(let i=0;i<55;i++){
        const mid=(low+high)/2;
        const result=simulateMile(calibrationCar,selectedRun.launch_rpm,mid,effectiveWheelDiameter);
        best=mid;
        if(result.theoreticalTimeS>target) low=mid;
        else high=mid;
      }
      return {coefficient:best,error:null,baseTime:simulateMile(calibrationCar,selectedRun.launch_rpm,1).theoreticalTimeS};
    }catch(e){return {coefficient:1,error:e instanceof Error?e.message:'Calibration impossible.',baseTime:null as number|null};}
  },[car,selectedRun?.id,selectedRun?.final_time_s,selectedRun?.launch_rpm,effectiveWheelDiameter]);
  const coefficient=calibration.coefficient;
  const simulation=useMemo<{result:MileSimulation|null;error:string|null}>(()=>{
    if(!car)return {result:null,error:null};
    const simulationCar={...car,...snapshot,mass_kg:snapshot?.mass_kg??car.mass_kg,grip_rating:snapshot?.grip_rating??car.grip_rating} as Car;
    try{return {result:simulateMile(simulationCar,selectedRun?.launch_rpm,coefficient,effectiveWheelDiameter),error:null};}
    catch(e){return {result:null,error:e instanceof Error?e.message:'Erreur inconnue pendant la simulation.'};}
  },[car,selectedRun?.id,selectedRun?.launch_rpm,coefficient,effectiveWheelDiameter]);
  const sim=simulation.result;
  const actual=selectedRun?.final_time_s==null?null:Number(selectedRun.final_time_s);
  const snapshotMissing=!!selectedRun&&(!snapshot?.mass_kg||!snapshot?.grip_rating);
  if(!car)return <section className={panel}><h2 className="font-semibold text-lg">Simulation du mile</h2><p className="mt-2 text-sm text-zinc-400">Sélectionne une voiture.</p></section>;
  return <div className="space-y-6">
    <section className={panel+" space-y-4"}>
      <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-orange-400"/><div><h2 className="font-semibold text-lg">Run théorique — {car.name}</h2><p className="text-xs text-zinc-500">Simulation dynamique de 0 à 1 609,344 m · réglage actuel de la voiture</p></div></div>
      {simulation.error?<div className="rounded-lg border border-red-900 bg-red-950/30 p-4 text-sm text-red-200"><div className="flex gap-2 items-center font-medium mb-1"><AlertTriangle className="w-4 h-4"/> Simulation impossible</div>{simulation.error}</div>:sim&&<>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metric icon={<Timer className="w-4 h-4"/>} label="Temps simulé corrigé" value={fmt(sim.theoreticalTimeS)+" s"}/>
          <Metric icon={<Gauge className="w-4 h-4"/>} label="Vitesse à l'arrivée" value={fmt(sim.speedKmh,1)+" km/h"}/>
          <Metric icon={<Activity className="w-4 h-4"/>} label="Régime à l'arrivée" value={fmt(sim.arrivalRpm,0)+" tr/min"}/>
          <Metric icon={<Flag className="w-4 h-4"/>} label="Rapport à l'arrivée" value={sim.arrivalGear+"e"}/>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-medium">Progression sur le mile</span><span className="text-zinc-500">0 → 1 609,344 m</span></div>
          <svg viewBox="0 0 900 190" role="img" aria-label="Position théorique des changements de rapports sur le mile" className="w-full h-auto">
            <line x1="42" y1="83" x2="858" y2="83" stroke="#71717a" strokeWidth="5" strokeLinecap="round"/>
            <circle cx="42" cy="83" r="10" fill="#34d399"/><circle cx="858" cy="83" r="10" fill="#fb923c"/>
            <text x="42" y="35" fill="#d4d4d8" fontSize="16" textAnchor="start">DÉPART · 0 m</text>
            <text x="858" y="35" fill="#d4d4d8" fontSize="16" textAnchor="end">ARRIVÉE · 1 609 m</text>
            {sim.shifts.map((s,i)=>{const x=42+(s.distanceM/1609.344)*816;return <g key={i}><line x1={x} y1="58" x2={x} y2="108" stroke="#f59e0b" strokeWidth="3"/><circle cx={x} cy="83" r="7" fill="#f59e0b"/><text x={x} y={i%2===0?132:158} fill="#fbbf24" fontSize="14" textAnchor="middle">{s.fromGear}→{s.toGear} · {Math.round(s.distanceM)} m</text></g>;})}
            <text x="42" y="180" fill="#a1a1aa" fontSize="12">Départ</text><text x="858" y="180" fill="#a1a1aa" fontSize="12" textAnchor="end">Mile</text>
          </svg>
        </div>
        {sim.shifts.length>0&&<div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Distance</th><th>Temps</th><th>Vitesse</th><th>Régime avant</th><th>Régime après</th><th>Coupure</th></tr></thead><tbody>{sim.shifts.map(s=><tr key={s.fromGear} className="border-b border-zinc-800/60"><td className="py-2 text-orange-300">{s.fromGear} → {s.toGear}</td><td>{fmt(s.distanceM,1)} m</td><td>{fmt(s.timeS)} s</td><td>{fmt(s.speedKmh,1)} km/h</td><td>{fmt(s.rpmBefore,0)}</td><td>{fmt(s.rpmAfter,0)}</td><td>{fmt(s.cutMs,1)} ms</td></tr>)}</tbody></table></div>}
      </>}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 text-sm">
        <p>Diamètre roulant utilisé : <strong className="text-zinc-100">{fmt(effectiveWheelDiameter??car.wheel_diameter_in,2)} pouces</strong></p>
        {rollingDiameter.diameter!==null?<p className="mt-1 text-xs text-emerald-300">{rollingDiameter.method==='reference'?'Calculé depuis la vitesse de référence en 1ʳᵉ au rupteur (RB=5.000, RF=5.000) et le régime rupteur.':'Estimation de secours à partir de '+rollingDiameter.samples.length+' passages réels : '+rollingDiameter.samples.map(v=>fmt(v,2)+'″').join(' · ')} Le diamètre de jante enregistré dans la fiche voiture n'est pas modifié.</p>:<p className="mt-1 text-xs text-zinc-500">{rollingDiameter.samples.length>0?'Pas assez de passages exploitables (2 minimum) et données 5/5/rupteur manquantes :':'Données 5/5 ou régime rupteur manquants, et aucune mesure exploitable.'} Utilisation du diamètre renseigné dans la fiche voiture.</p>}
      </div>
      <div className="grid sm:grid-cols-2 gap-3 text-sm text-zinc-400">
        <p>Masse utilisée : <strong className="text-zinc-200">{car.mass_kg?fmt(car.mass_kg,0)+' kg':'manquante'}</strong></p>
        <p>Adhérence du jeu : <strong className="text-zinc-200">{car.grip_rating?fmt(car.grip_rating,0):'manquante'}</strong></p>
      </div>
      {snapshotMissing&&<p className="text-xs text-amber-300">Attention : le run réel sélectionné a été enregistré avant l'ajout de la masse et de l'adhérence dans son instantané. Le coefficient compare donc la simulation actuelle à un run dont ces deux valeurs historiques ne sont pas garanties identiques.</p>}
    </section>
    <section className={panel+" space-y-4"}>
      <div><h3 className="font-semibold">Calibration — coefficient global ajusté sur le temps au mile</h3><p className="text-xs text-zinc-500 mt-1">Le coefficient global est recherché par itérations pour que le temps simulé au mile corresponde au temps total du run réel sélectionné. Il est appliqué à chaque accélération pendant toute la simulation. Cette calibration ajuste le temps total ; les vitesses et les passages restent des contrôles indépendants.</p></div>
      <label className="block text-sm text-zinc-400">Run réel de référence<select value={selectedRun?.id??''} onChange={e=>setCalibrationRunId(e.target.value)} className={field+" mt-1"} disabled={!realRuns.length}>{realRuns.length?realRuns.map(r=><option key={r.id} value={r.id}>{r.label||'Run sans nom'} · {fmt(r.final_time_s)} s</option>):<option value="">Aucun run réel</option>}</select></label>
      <div className="grid sm:grid-cols-3 gap-3">
        <Metric icon={<Timer className="w-4 h-4"/>} label="Temps simulé corrigé" value={sim?fmt(sim.theoreticalTimeS)+' s':'—'}/>
        <Metric icon={<Timer className="w-4 h-4"/>} label="Temps réel du jeu" value={actual?fmt(actual)+' s':'—'}/>
        <Metric icon={<Calculator className="w-4 h-4"/>} label="Coefficient d’accélération" value={calibration.error?'—':fmt(coefficient,5)}/>
      </div>
      {!calibration.error?<div className="rounded-lg border border-emerald-900 bg-emerald-950/30 p-3 space-y-1"><p className="text-sm text-emerald-300 font-semibold">Coefficient global appliqué : {fmt(coefficient,5)}</p><p className="text-xs text-zinc-400">Temps simulé sans correction : {calibration.baseTime==null?'—':fmt(calibration.baseTime)+' s'} · temps réel cible : {actual==null?'—':fmt(actual)+' s'}. Le coefficient est ajusté pour faire correspondre le temps total ; les autres mesures permettent de vérifier si le modèle reproduit aussi les vitesses et les passages.</p></div>:<p className="rounded-lg border border-amber-900 bg-amber-950/20 p-3 text-xs text-amber-300">Calibration impossible : {calibration.error} La simulation utilise le coefficient 1.</p>}
    </section>
    <section className={panel+" space-y-3"}>
      <div><h3 className="font-semibold">Comparaison : simulation / mesure</h3><p className="text-xs text-zinc-500 mt-1">Les résultats calculés sont affichés à côté des valeurs réellement enregistrées pour le run de référence sélectionné.</p></div>
      {!selectedRun?<p className="text-sm text-zinc-500">Aucun run réel disponible pour effectuer une comparaison.</p>:<>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Mesure</th><th>Calculée</th><th>Mesurée</th><th>Écart</th></tr></thead><tbody>
          <CompareRow label="Temps au mile" calculated={sim?.theoreticalTimeS} measured={actual} unit="s"/>
          <CompareRow label="Vitesse enregistrée / arrivée" calculated={sim?.speedKmh} measured={selectedRun.vmax_kmh==null?null:Number(selectedRun.vmax_kmh)} unit="km/h" digits={1}/>
          <CompareRow label="Régime à l'arrivée" calculated={sim?.arrivalRpm} measured={selectedRun.arrival_rpm==null?null:Number(selectedRun.arrival_rpm)} unit="tr/min" digits={0}/>
        </tbody></table></div>
        <div className="space-y-2"><h4 className="text-sm font-medium">Comparaison des passages</h4>
          {(!selectedRun.shifts?.length&&!sim?.shifts.length)?<p className="text-xs text-zinc-500">Aucun passage enregistré ou simulé.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Temps calculé</th><th>Temps mesuré</th><th>Vitesse calculée</th><th>Vitesse mesurée</th><th>RPM calculé</th><th>RPM mesuré</th></tr></thead><tbody>
            {Array.from({length:Math.max(sim?.shifts.length??0,selectedRun.shifts?.length??0)},(_,i)=>{
              const calculated=sim?.shifts[i];
              const measured=selectedRun.shifts?.find(s=>Number(s.gear)===i+1);
              return <tr key={i} className="border-b border-zinc-800/60"><td className="py-2 text-orange-300">{i+1} → {i+2}</td><td>{calculated?fmt(calculated.timeS)+' s':'—'}</td><td>{measured?fmt(Number(measured.time_s))+' s':'—'}</td><td>{calculated?fmt(calculated.speedKmh,1)+' km/h':'—'}</td><td>{measured?fmt(Number(measured.speed_kmh),1)+' km/h':'—'}</td><td>{calculated?fmt(calculated.rpmBefore,0):'—'}</td><td>{measured?fmt(Number(measured.rpm),0):'—'}</td></tr>;
            })}
          </tbody></table></div>}
        </div>
      </>}
    </section>
    {sim&&<section className={panel+" space-y-2"}><h3 className="font-semibold">Hypothèses et limites du modèle</h3><ul className="list-disc pl-5 space-y-1 text-xs text-zinc-400">{sim.notes.map((n,i)=><li key={i}>{n}</li>)}</ul></section>}
  </div>;
}
function CompareRow({label,calculated,measured,unit,digits=3}:{label:string;calculated:number|null|undefined;measured:number|null|undefined;unit:string;digits?:number}){
  const valid=calculated!=null&&measured!=null&&Number.isFinite(Number(calculated))&&Number.isFinite(Number(measured));
  const delta=valid?Number(calculated)-Number(measured):null;
  return <tr className="border-b border-zinc-800/60"><td className="py-2">{label}</td><td>{calculated==null?'—':fmt(calculated,digits)+' '+unit}</td><td>{measured==null?'—':fmt(measured,digits)+' '+unit}</td><td className={delta==null?'text-zinc-500':Math.abs(delta)<0.01?'text-emerald-400':'text-amber-300'}>{delta==null?'—':(delta>0?'+':'')+fmt(delta,digits)+' '+unit}</td></tr>;
}
function Metric({icon,label,value}:{icon:ReactNode;label:string;value:string}){return <div className="rounded-lg bg-zinc-800/70 p-3"><div className="flex items-center gap-2 text-xs text-zinc-400">{icon}{label}</div><p className="font-mono text-lg mt-1">{value}</p></div>}
