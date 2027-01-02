import { useEffect, useMemo, useState } from 'react';
import type { Car, Run } from '../lib/supabase';
import { Activity, AlertTriangle, Gauge, Trophy } from 'lucide-react';

interface Props { car: Car | null; runs: Run[] }
type Point = { distance: number; speed: number; time: number };
type SimShift = { gear: number; distance: number; time: number; speed: number; rpmBefore: number; rpmAfter: number };
type Simulation = { points: Point[]; shifts: SimShift[]; time: number; speed: number; arrivalRpm: number; error?: string };
type Candidate = { rf: number; ratios: number[]; simulation: Simulation };
const MILE = 1609.344;
const panel = 'rounded-xl border border-zinc-800 bg-zinc-900 p-5';
const fmt = (n: number | null | undefined, digits = 2) => n == null || !Number.isFinite(n) ? '—' : n.toFixed(digits).replace('.', ',');
const n = (v: unknown, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;

function interpolate(points: { rpm: number; value: number }[], rpm: number, fallback: number) {
  const valid = points.filter(p => Number.isFinite(p.rpm) && Number.isFinite(p.value)).sort((a,b) => a.rpm-b.rpm);
  if (!valid.length) return fallback;
  if (rpm <= valid[0].rpm) return valid[0].value;
  if (rpm >= valid[valid.length-1].rpm) return valid[valid.length-1].value;
  for (let i=1;i<valid.length;i++) {
    if (rpm <= valid[i].rpm) {
      const a=valid[i-1], b=valid[i], ratio=(rpm-a.rpm)/(b.rpm-a.rpm);
      return a.value+(b.value-a.value)*ratio;
    }
  }
  return fallback;
}

function simulate(car: Car, rf: number, ratios: number[], launchRpm: number, capturePoints = true): Simulation {
  const mass=n(car.mass_kg), diameter=n(car.wheel_diameter_in)*0.0254, limiter=n(car.max_ecu_rpm);
  const cut=Math.max(0,n(car.shift_time_ms))/1000;
  if (!(mass>0 && diameter>0 && limiter>0 && rf>0 && ratios.length>=2 && ratios.every(v=>v>0))) {
    return { points:[], shifts:[], time:0, speed:0, arrivalRpm:0, error:'Données physiques ou transmission invalides.' };
  }
  const torque=(car.torque_curve??[]).map(p=>({rpm:n(p.rpm),value:n(p.nm)})).filter(p=>p.value>0);
  const power=(car.power_curve??[]).map(p=>({rpm:n(p.rpm),value:n(p.kw)})).filter(p=>p.value>0);
  if(torque.length<2 || power.length<2) return { points:[], shifts:[], time:0, speed:0, arrivalRpm:0, error:'Les courbes moteur couple et puissance doivent contenir au moins deux points.' };
  if(ratios.some((v,i)=>i>0&&v>=ratios[i-1])) return { points:[], shifts:[], time:0, speed:0, arrivalRpm:0, error:'Les rapports doivent être classés du plus court au plus long (RB décroissants).' };

  const radius=diameter/2, circumference=Math.PI*diameter, eta=0.90, rho=1.225, cx=0.30, frontalArea=2.00;
  const dt=0.02;
  let distance=0, speed=0, time=0, gear=0, lastSaved=0;
  const points:Point[]=capturePoints?[{distance:0,speed:0,time:0}]:[], shifts:SimShift[]=[];
  const maxSteps=12000;
  for(let step=0;step<maxSteps && distance<MILE;step++) {
    const rpmFromSpeed=speed/circumference*60*ratios[gear]*rf;
    const rpm=speed<0.25 ? Math.max(1000,launchRpm) : rpmFromSpeed;
    if(rpm>=limiter && gear<ratios.length-1) {
      const rpmAfter=limiter*ratios[gear+1]/ratios[gear];
      shifts.push({gear:gear+1,distance,time,speed,rpmBefore:limiter,rpmAfter});
      time+=cut;
      if(capturePoints) points.push({distance,speed,time});
      gear++;
      continue;
    }
    const engineRpm=Math.min(limiter,Math.max(1000,rpm));
    const torqueNm=interpolate(torque,engineRpm,0);
    const powerKw=interpolate(power,engineRpm,0);
    const wheelForceTorque=torqueNm*ratios[gear]*rf*eta/radius;
    const wheelForcePower=powerKw*1000*eta/Math.max(speed,1.5);
    const drag=0.5*rho*cx*frontalArea*speed*speed;
    let driveForce=Math.min(wheelForceTorque,wheelForcePower);
    if(rpm>=limiter && gear===ratios.length-1) driveForce=0;
    const acceleration=(driveForce-drag)/mass;
    const nextSpeed=Math.max(0,speed+acceleration*dt);
    const nextDistance=distance+(speed+nextSpeed)*0.5*dt;
    time+=dt;
    distance=nextDistance;
    speed=nextSpeed;
    if(capturePoints && (time-lastSaved>=0.10 || distance>=MILE)) {
      points.push({distance:Math.min(distance,MILE),speed,time});
      lastSaved=time;
    }
    if(speed<0.05 && time>5) return {points,shifts,time,speed,arrivalRpm:0,error:'La simulation ne parvient pas à accélérer. Vérifie les rapports et les courbes moteur.'};
  }
  if(distance<MILE) return {points,shifts,time,speed,arrivalRpm:0,error:'Le mile n’est pas atteint avec ces réglages (limite de simulation dépassée).'};
  if(capturePoints) {
    const last=points[points.length-1];
    if(last && last.distance<MILE) points.push({distance:MILE,speed,time});
  }
  const arrivalRpm=speed/circumference*60*ratios[gear]*rf;
  return {points,shifts,time,speed,arrivalRpm};
}

function measuredReference(run: Run): Point[] {
  const shifts=[...(run.shifts??[])].filter(s=>n(s.time_s)>0&&n(s.speed_kmh)>0).sort((a,b)=>a.time_s-b.time_s);
  const total=n(run.final_time_s);
  if(!(total>0)) return [];
  const raw:Point[]=[{distance:0,speed:0,time:0}];
  let prevTime=0, prevSpeed=0, distance=0;
  for(const shift of shifts) {
    const t=Math.min(total,n(shift.time_s)), v=n(shift.speed_kmh)/3.6;
    if(t<=prevTime) continue;
    distance+=(prevSpeed+v)*0.5*(t-prevTime);
    raw.push({distance,speed:v,time:t});
    prevTime=t; prevSpeed=v;
  }
  const endSpeed=n(run.vmax_kmh)/3.6;
  if(total>prevTime) {
    distance+=(prevSpeed+endSpeed)*0.5*(total-prevTime);
    raw.push({distance,speed:endSpeed,time:total});
  }
  const scale=distance>0?MILE/distance:1;
  return raw.map(p=>({...p,distance:p.distance*scale}));
}

function SpeedChart({ reference, simulation }: { reference: Point[]; simulation: Point[] }) {
  const maxSpeed=Math.max(20,...reference.map(p=>p.speed*3.6),...simulation.map(p=>p.speed*3.6))*1.12;
  const width=900, height=330, left=62, right=24, top=24, bottom=48;
  const x=(d:number)=>left+(Math.max(0,Math.min(MILE,d))/MILE)*(width-left-right);
  const y=(v:number)=>height-bottom-(v*3.6/maxSpeed)*(height-top-bottom);
  const path=(pts:Point[])=>pts.map((p,i)=>`${i?'L':'M'} ${x(p.distance).toFixed(1)} ${y(p.speed).toFixed(1)}`).join(' ');
  const yTicks=Array.from({length:5},(_,i)=>maxSpeed*i/4);
  return <div className="overflow-x-auto">
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[620px]" role="img" aria-label="Comparaison de la vitesse sur un mile">
      {yTicks.map(v=><g key={v}><line x1={left} x2={width-right} y1={y(v/3.6)} y2={y(v/3.6)} stroke="#3f3f46" strokeDasharray="4 5"/><text x={left-10} y={y(v/3.6)+4} fill="#a1a1aa" fontSize="11" textAnchor="end">{Math.round(v)}</text></g>)}
      {[0,0.25,0.5,0.75,1].map(f=><g key={f}><line x1={x(MILE*f)} x2={x(MILE*f)} y1={top} y2={height-bottom} stroke="#3f3f46" strokeDasharray="3 6"/><text x={x(MILE*f)} y={height-18} fill="#a1a1aa" fontSize="11" textAnchor="middle">{(MILE*f).toFixed(0)} m</text></g>)}
      <path d={path(reference)} fill="none" stroke="#f59e0b" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
      <path d={path(simulation)} fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
      {simulation.filter((_,i)=>i%Math.max(1,Math.floor(simulation.length/40))===0).map((p,i)=><circle key={i} cx={x(p.distance)} cy={y(p.speed)} r="2.5" fill="#38bdf8"/>)}
      <text x={left} y={14} fill="#a1a1aa" fontSize="11">Vitesse (km/h)</text>
      <text x={width-right} y={height-2} fill="#a1a1aa" fontSize="11" textAnchor="end">Distance (m) · 1 mile = 1 609,344 m</text>
    </svg>
  </div>;
}

function makeCandidates(baseRf:number, baseRatios:number[], count:number): Array<{rf:number;ratios:number[]}> {
  const gears=baseRatios.length, out:Array<{rf:number;ratios:number[]}>=[];
  const minGap=gears>=7?0.82:gears>=5?0.74:0.62;
  const maxGap=gears>=7?0.94:gears>=5?0.90:0.87;
  const add=(rf:number, ratios:number[])=>{
    const clean=ratios.map(v=>Math.max(0.4,Math.min(5,Math.round(v*1000)/1000)));
    if(clean.some((v,i)=>i>0&&v>=clean[i-1])) return;
    if(rf<1||rf>5) return;
    out.push({rf:Math.round(rf*1000)/1000,ratios:clean});
  };
  add(baseRf,baseRatios);
  for(let k=0;k<Math.floor(count*0.65);k++) {
    const scale=0.82+Math.random()*0.36;
    const rf=baseRf*(0.78+Math.random()*0.44);
    const ratios=baseRatios.map((v,i)=>v*(i===0?scale:scale*(0.88+Math.random()*0.24)));
    for(let i=1;i<ratios.length;i++) if(ratios[i]>=ratios[i-1]) ratios[i]=ratios[i-1]*(minGap+Math.random()*(maxGap-minGap));
    add(rf,ratios);
  }
  while(out.length<count) {
    const first=1.8+Math.random()*2.7;
    const ratios=[first];
    for(let i=1;i<gears;i++) ratios.push(ratios[i-1]*(minGap+Math.random()*(maxGap-minGap)));
    add(1+Math.random()*4,ratios);
  }
  return out;
}

export default function TestSimulation({car,runs}:Props) {
  const bestRun=useMemo(()=>car?runs.filter(r=>r.car_id===car.id&&n(r.final_time_s)>0&&n(r.vmax_kmh)>0).sort((a,b)=>n(a.final_time_s)-n(b.final_time_s))[0]??null:null,[car,runs]);
  const [rf,setRf]=useState('');
  const [ratios,setRatios]=useState<number[]>([]);
  const [bestCandidate,setBestCandidate]=useState<Candidate|null>(null);
  const [ranking,setRanking]=useState<Candidate[]>([]);
  const [searching,setSearching]=useState(false);
  const [progress,setProgress]=useState(0);
  const [searchMessage,setSearchMessage]=useState('');
  useEffect(()=>{
    setRf(car?.final_drive!=null?String(car.final_drive):'');
    setRatios(car?(car.ratios??[]).slice(0,car.gears_count).map(v=>n(v)):[]);
    setBestCandidate(null); setRanking([]); setProgress(0); setSearchMessage('');
  },[car?.id]);
  const reference=useMemo(()=>bestRun?measuredReference(bestRun):[],[bestRun]);
  const launchRpm=n(bestRun?.launch_rpm, n(car?.optimal_min_rpm,2000));
  const bestRunSnapshot = (bestRun?.car_snapshot ?? bestRun ?? {}) as Partial<Car> & { final_drive?: number | null; ratios?: number[]; gears_count?: number };
  const bestRunRf = n(bestRunSnapshot.final_drive, NaN);
  const bestRunRatios = Array.isArray(bestRunSnapshot.ratios) ? bestRunSnapshot.ratios.slice(0, bestRunSnapshot.gears_count ?? car?.gears_count ?? 0).map(v=>n(v, NaN)) : [];
  const bestRunTotals = bestRunRatios.map(v=>v * bestRunRf);
  const proposalTotals = bestCandidate ? bestCandidate.ratios.map(v=>v * bestCandidate.rf) : [];
  const hasBestRunTotals = bestRunRf > 0 && bestRunRatios.length > 0 && bestRunRatios.every(v=>Number.isFinite(v) && v > 0);
  const simulation=useMemo(()=>{
    if(!car) return null;
    if(bestCandidate) return simulate(car,bestCandidate.rf,bestCandidate.ratios,launchRpm);
    if(!rf.trim()) return null;
    return simulate(car,n(rf),ratios,launchRpm);
  },[car,rf,ratios,launchRpm,bestCandidate]);
  const runOptimization=async()=>{
    if(!car || missing.length>0) return;
    setSearching(true); setProgress(0); setSearchMessage('Préparation des combinaisons…'); setBestCandidate(null); setRanking([]);
    const baseRf=n(car.final_drive,3);
    const baseRatios=(car.ratios??[]).slice(0,car.gears_count).map(v=>n(v));
    const candidates=makeCandidates(baseRf,baseRatios,1200);
    const results:Candidate[]=[];
    for(let start=0;start<candidates.length;start+=12) {
      const batch=candidates.slice(start,start+12);
      for(const candidate of batch) {
        const result=simulate(car,candidate.rf,candidate.ratios,launchRpm,false);
        if(!result.error && Number.isFinite(result.time)) results.push({...candidate,simulation:result});
      }
      setProgress(Math.min(100,Math.round((start+batch.length)/candidates.length*100)));
      setSearchMessage(`${start+batch.length} / ${candidates.length} combinaisons simulées`);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    results.sort((a,b)=>a.simulation.time-b.simulation.time);
    const top=results.slice(0,5).map(item=>({...item,simulation:simulate(car,item.rf,item.ratios,launchRpm,true)}));
    setRanking(top); setBestCandidate(top[0]??null);
    setSearchMessage(top.length?`${results.length} simulations valides · meilleure combinaison retenue`:'Aucune combinaison n’a permis d’atteindre le mile.');
    setSearching(false);
  };
  if(!car) return <section className={panel}><h2 className="text-lg font-semibold">Test — simulation comparative</h2><p className="mt-2 text-sm text-zinc-400">Sélectionne une voiture pour préparer une simulation.</p></section>;
  const missing:string[]=[];
  if(!(n(car.mass_kg)>0)) missing.push('masse');
  if(!(n(car.wheel_diameter_in)>0)) missing.push('diamètre des roues');
  if(!(n(car.max_ecu_rpm)>0)) missing.push('régime du rupteur');
  if(!(Number.isInteger(n(car.gears_count))&&n(car.gears_count)>=2&&n(car.gears_count)<=9)) missing.push('nombre de rapports valide (2 à 9)');
  if(!(n(car.final_drive)>=1&&n(car.final_drive)<=5)) missing.push('rapport final de référence (RF entre 1 et 5)');
  const sourceRatios=(car.ratios??[]).slice(0,car.gears_count).map(v=>n(v));
  if(sourceRatios.length!==car.gears_count||sourceRatios.some((v,i)=>!(v>=0.4&&v<=5)||(i>0&&v>=sourceRatios[i-1]))) missing.push('boîte de référence valide (rapports RB décroissants)');
  const requiredRpms:number[]=[];
  for(let rpm=2000;rpm<=n(car.max_ecu_rpm);rpm+=1000) requiredRpms.push(rpm);
  if(requiredRpms[requiredRpms.length-1]!==n(car.max_ecu_rpm)) requiredRpms.push(n(car.max_ecu_rpm));
  const missingTorque=requiredRpms.filter(rpm=>!(car.torque_curve??[]).some(p=>n(p.rpm)===rpm&&n(p.nm)>0));
  const missingPower=requiredRpms.filter(rpm=>!(car.power_curve??[]).some(p=>n(p.rpm)===rpm&&n(p.kw)>0));
  if(missingTorque.length) missing.push('courbe de couple incomplète : '+missingTorque.join(', ')+' tr/min');
  if(missingPower.length) missing.push('courbe de puissance incomplète : '+missingPower.join(', ')+' tr/min');
  const simError=simulation?.error;
  const shiftDistance=(d:number)=>fmt(d,0);
  return <div className="space-y-5">
    <section className={panel+' space-y-4'}>
      <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-sky-500/15 text-sky-300"><Activity className="h-6 w-6"/></div><div><h2 className="text-lg font-semibold">Test — simulation comparative du mile</h2><p className="text-xs text-zinc-500">{car.name} · modèle physique expérimental v1</p></div></div>
      {missing.length>0&&<div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200"><p className="font-semibold">Données nécessaires manquantes</p><p className="mt-1">{missing.join(' · ')}</p></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-300"><Trophy className="h-4 w-4"/> Meilleur temps réel</div><p className="mt-2 font-mono text-3xl font-bold text-white">{bestRun?fmt(n(bestRun.final_time_s),3)+' s':'—'}</p><p className="mt-1 text-xs text-zinc-400">{bestRun?.label||'Aucun run'} · {bestRun?fmt(n(bestRun.vmax_kmh),1)+' km/h':'en attente'}</p></div>
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-4"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-sky-300"><Gauge className="h-4 w-4"/> Meilleure combinaison simulée</div><p className="mt-2 font-mono text-3xl font-bold text-white">{simulation&&!simError?fmt(simulation.time,3)+' s':'—'}</p><p className="mt-1 text-xs text-zinc-400">{simulation&&!simError?fmt(simulation.speed*3.6,1)+' km/h à l’arrivée':'Simulation indisponible'}</p></div>
      </div>
      {simulation&&!simError&&bestRun&&<div className={`rounded-lg border p-3 text-sm ${simulation.time<n(bestRun.final_time_s)?'border-emerald-500/30 bg-emerald-500/10 text-emerald-300':'border-amber-500/30 bg-amber-500/10 text-amber-200'}`}><b>{simulation.time<n(bestRun.final_time_s)?'Gain estimé':'Écart estimé'} :</b> {fmt(Math.abs(n(bestRun.final_time_s)-simulation.time),3)} s {simulation.time<n(bestRun.final_time_s)?'plus rapide':'plus lent'} que le meilleur run. Estimation théorique, à valider en jeu.</div>}
      {simError&&<div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"><AlertTriangle className="mr-2 inline h-4 w-4"/>{simError}</div>}
    </section>

    <section className={panel+' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Recherche automatique du meilleur réglage</h3><p className="text-xs text-zinc-500">Le Test explore indépendamment les combinaisons RF/RB et conserve celles qui donnent le meilleur temps simulé. La boîte enregistrée n’est jamais modifiée.</p></div>
        <button type="button" onClick={runOptimization} disabled={searching||missing.length>0} className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"><Activity className="h-4 w-4"/>{searching?'Recherche en cours…':'Calculer les meilleures boîtes'}</button>
      </div>
      {searching&&<div className="space-y-2"><div className="h-2 overflow-hidden rounded-full bg-zinc-800"><div className="h-full rounded-full bg-sky-400 transition-all" style={{width:progress+'%'}}/></div><p className="text-xs text-zinc-400">{searchMessage}</p></div>}
      {!searching&&searchMessage&&<p className="text-xs text-zinc-300">{searchMessage}</p>}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">Régime de lancement utilisé : <b className="text-zinc-200">{fmt(launchRpm,0)} tr/min</b> · {car.gears_count} rapports · 1 200 combinaisons explorées à chaque recherche.</div>
      {bestCandidate&&<div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
        <p className="font-semibold text-emerald-300">Meilleure combinaison trouvée</p>
        <p className="text-xs text-zinc-400">La démultiplication totale de chaque rapport correspond à RF × RB. C’est cette valeur qui permet de comparer directement les deux transmissions.</p>
        <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-xs">
          <thead><tr className="border-b border-zinc-800 text-left text-zinc-500"><th className="py-2">Rapport</th><th>Best run · démultiplication totale</th><th>Proposition · démultiplication totale</th><th>Écart</th></tr></thead>
          <tbody>{bestCandidate.ratios.map((_,i)=>{const actual=bestRunTotals[i];const proposed=proposalTotals[i];const delta=Number.isFinite(actual)?proposed-actual:NaN;return <tr key={i} className="border-b border-zinc-800/60"><td className="py-2 font-semibold">{i+1}{i===0?'ʳᵉ':'ᵉ'}</td><td className="font-mono text-amber-300">{hasBestRunTotals&&Number.isFinite(actual)?fmt(actual,3):'—'}</td><td className="font-mono text-sky-300">{fmt(proposed,3)}</td><td className="font-mono">{Number.isFinite(delta)?(delta>0?'+':'')+fmt(delta,3):'—'}</td></tr>;})}</tbody>
        </table></div>
        {!hasBestRunTotals&&<p className="text-xs text-amber-300">Les rapports du best run ne sont pas présents dans son instantané historique : seule la proposition peut être affichée.</p>}
      </div>}
      {ranking.length>1&&<div className="overflow-x-auto"><table className="w-full min-w-[600px] text-xs"><thead><tr className="border-b border-zinc-800 text-left text-zinc-500"><th className="py-2">Rang</th><th>RF</th>{ratios.map((_,i)=><th key={i}>RB{i+1}</th>)}<th>Temps estimé</th></tr></thead><tbody>{ranking.map((item,i)=><tr key={i} className="border-b border-zinc-800/60"><td className="py-2">{i===0?'🥇':'#'+(i+1)}</td><td className="font-mono">{fmt(item.rf,3)}</td>{item.ratios.map((v,j)=><td key={j} className="font-mono">{fmt(v,3)}</td>)}<td className="font-mono text-sky-300">{fmt(item.simulation.time,3)} s</td></tr>)}</tbody></table></div>}
    </section>

    <section className={panel+' space-y-3'}>
      <div><h3 className="font-semibold">Comparaison sur 1 mile</h3><p className="text-xs text-zinc-500">Vitesse en fonction de la distance. Orange : meilleur run réel · bleu : meilleure combinaison calculée.</p></div>
      {reference.length&&simulation&&!simError?<><SpeedChart reference={reference} simulation={simulation.points}/><div className="flex flex-wrap gap-4 text-xs"><span className="flex items-center gap-2 text-amber-300"><i className="h-1 w-6 rounded bg-amber-400"/> Meilleur temps réel</span><span className="flex items-center gap-2 text-sky-300"><i className="h-1 w-6 rounded bg-sky-400"/> Meilleure combinaison simulée</span></div></>:<p className="rounded-lg border border-dashed border-zinc-700 p-6 text-center text-sm text-zinc-500">Le graphique apparaîtra lorsque le run de référence et les données de simulation seront disponibles.</p>}
    </section>

    <section className={panel+' space-y-3'}>
      <h3 className="font-semibold">Position des changements de rapport</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <div><p className="mb-2 text-sm font-semibold text-amber-300">Meilleur run réel</p>{bestRun?.shifts?.length?<div className="space-y-2">{bestRun.shifts.slice().sort((a,b)=>a.gear-b.gear).map(s=>{const p=reference.find(v=>Math.abs(v.time-s.time_s)<0.001);return <div key={s.gear} className="flex justify-between gap-2 rounded-lg bg-zinc-950/60 px-3 py-2 text-xs"><b>{s.gear}→{s.gear+1}</b><span>{fmt(p?.distance,0)} m estimés</span><span>{fmt(s.speed_kmh,1)} km/h</span><span>{fmt(s.rpm??null,0)} tr/min</span></div>;})}</div>:<p className="text-xs text-zinc-500">Aucun passage enregistré.</p>}</div>
        <div><p className="mb-2 text-sm font-semibold text-sky-300">Meilleure combinaison simulée</p>{simulation&&!simError&&simulation.shifts.length?<div className="space-y-2">{simulation.shifts.map(s=><div key={s.gear} className="flex flex-wrap justify-between gap-2 rounded-lg bg-zinc-950/60 px-3 py-2 text-xs"><b>{s.gear}→{s.gear+1}</b><span>{shiftDistance(s.distance)} m</span><span>{fmt(s.speed*3.6,1)} km/h</span><span>{fmt(s.rpmAfter,0)} tr/min après passage</span><span>{fmt(s.time,2)} s</span></div>)}</div>:<p className="text-xs text-zinc-500">Aucun passage simulé ou simulation indisponible.</p>}</div>
      </div>
      {simulation&&!simError&&<div className="grid gap-3 sm:grid-cols-3"><div className="rounded-lg bg-zinc-950/60 p-3"><p className="text-xs text-zinc-500">Temps estimé au mile</p><p className="mt-1 font-mono text-xl font-bold text-sky-300">{fmt(simulation.time,3)} s</p></div><div className="rounded-lg bg-zinc-950/60 p-3"><p className="text-xs text-zinc-500">Vitesse à l’arrivée</p><p className="mt-1 font-mono text-xl font-bold">{fmt(simulation.speed*3.6,1)} km/h</p></div><div className="rounded-lg bg-zinc-950/60 p-3"><p className="text-xs text-zinc-500">Régime à l’arrivée</p><p className="mt-1 font-mono text-xl font-bold">{fmt(simulation.arrivalRpm,0)} tr/min</p></div></div>}
    </section>
    <p className="px-1 text-[11px] leading-relaxed text-zinc-500">Recherche expérimentale : 1 200 combinaisons RF/RB sont explorées à chaque lancement. La simulation intègre les courbes couple/puissance, la masse, le diamètre des roues, les rapports, le RF, le rendement de transmission (90 %) et la traînée (Cx 0,30 · surface 2,00 m²). Les positions du run réel sont estimées à partir des temps et vitesses de passage, car le jeu ne fournit pas la distance à chaque changement de rapport. Le modèle ne simule pas encore précisément l’adhérence, le cabrage, le patinage ni les variations de coupure pendant le passage.</p>
  </div>;
}
