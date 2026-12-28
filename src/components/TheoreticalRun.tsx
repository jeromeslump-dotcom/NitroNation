import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Car, Run } from '../lib/supabase';
import { Activity, Gauge, Timer, Calculator, Flag, AlertTriangle } from 'lucide-react';
import { deriveAccelerationCoefficient, simulateMile, type MileSimulation } from '../lib/mileSimulator';

interface Props { car: Car | null; runs: Run[] }
const panel="bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const field="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const fmt=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toFixed(d).replace('.',',');
const key=(id:string)=>'nitronation-mile-calibration-'+id;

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
  const calibration=useMemo(()=>{
    if(!car||!selectedRun)return {result:null as ReturnType<typeof deriveAccelerationCoefficient>|null,error:null as string|null};
    try{
      const calibrationCar={...car,...snapshot,mass_kg:snapshot?.mass_kg??car.mass_kg,grip_rating:snapshot?.grip_rating??car.grip_rating} as Car;
      return {result:deriveAccelerationCoefficient(calibrationCar,selectedRun),error:null};
    }catch(e){return {result:null,error:e instanceof Error?e.message:'Calibration impossible.'};}
  },[car,selectedRun?.id]);
  const coefficient=calibration.result?.coefficient??1;
  const simulation=useMemo<{result:MileSimulation|null;error:string|null}>(()=>{
    if(!car)return {result:null,error:null};
    try{return {result:simulateMile(car,selectedRun?.launch_rpm,coefficient),error:null};}
    catch(e){return {result:null,error:e instanceof Error?e.message:'Erreur inconnue pendant la simulation.'};}
  },[car,selectedRun?.id,selectedRun?.launch_rpm,coefficient]);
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
      <div className="grid sm:grid-cols-2 gap-3 text-sm text-zinc-400">
        <p>Masse utilisée : <strong className="text-zinc-200">{car.mass_kg?fmt(car.mass_kg,0)+' kg':'manquante'}</strong></p>
        <p>Adhérence du jeu : <strong className="text-zinc-200">{car.grip_rating?fmt(car.grip_rating,0):'manquante'}</strong></p>
      </div>
      {snapshotMissing&&<p className="text-xs text-amber-300">Attention : le run réel sélectionné a été enregistré avant l'ajout de la masse et de l'adhérence dans son instantané. Le coefficient compare donc la simulation actuelle à un run dont ces deux valeurs historiques ne sont pas garanties identiques.</p>}
    </section>
    <section className={panel+" space-y-4"}>
      <div><h3 className="font-semibold">Calibration — un seul coefficient</h3><p className="text-xs text-zinc-500 mt-1">Le coefficient est calculé en comparant les accélérations mesurées entre les passages et celles du simulateur. La portion de départ est exclue car le patinage et le cabrage ne sont pas encore modélisés. La coupure du passage précédent est retirée du temps de chaque intervalle mesuré.</p></div>
      <label className="block text-sm text-zinc-400">Run réel de référence<select value={selectedRun?.id??''} onChange={e=>setCalibrationRunId(e.target.value)} className={field+" mt-1"} disabled={!realRuns.length}>{realRuns.length?realRuns.map(r=><option key={r.id} value={r.id}>{r.label||'Run sans nom'} · {fmt(r.final_time_s)} s · {r.created_at?new Date(r.created_at).toLocaleDateString('fr-FR'):''}</option>):<option value="">Aucun run réel</option>}</select></label>
      <div className="grid sm:grid-cols-3 gap-3">
        <Metric icon={<Timer className="w-4 h-4"/>} label="Temps simulé corrigé" value={sim?fmt(sim.theoreticalTimeS)+' s':'—'}/>
        <Metric icon={<Timer className="w-4 h-4"/>} label="Temps réel du jeu" value={actual?fmt(actual)+' s':'—'}/>
        <Metric icon={<Calculator className="w-4 h-4"/>} label="Coefficient d’accélération" value={calibration.result?fmt(coefficient,5):'—'}/>
      </div>
      {calibration.result?<div className="rounded-lg border border-emerald-900 bg-emerald-950/30 p-3 space-y-1"><p className="text-sm text-emerald-300 font-semibold">Coefficient appliqué à chaque accélération : {fmt(coefficient,5)}</p><p className="text-xs text-zinc-400">{calibration.result.intervals} intervalle(s) comparé(s) · accélération moyenne réelle {fmt(calibration.result.measuredMean,2)} m/s² · théorique {fmt(calibration.result.theoreticalMean,2)} m/s². Tous les temps, vitesses, distances et passages sont recalculés avec ce coefficient.</p></div>:<p className="rounded-lg border border-amber-900 bg-amber-950/20 p-3 text-xs text-amber-300">Coefficient non calculable : {calibration.error} La simulation reste affichée sans correction (coefficient 1).</p>}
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
