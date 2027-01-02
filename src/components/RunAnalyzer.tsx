import { useEffect, useState, type ReactNode } from 'react';
import { supabase, type Car, type Run, type ShiftPoint } from '../lib/supabase';
import { Trash2, CircleAlert, Timer, Gauge, Flag, RotateCcw, ChevronDown, Activity } from 'lucide-react';
import OcrImport, { type OcrMetrics } from './OcrImport';
interface Props { car: Car | null; runs: Run[]; onRunsChanged: () => void; onCarUpdated: (car: Car) => void }
const input = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const numberOrNull=(v:string)=>v.trim()===''?null:Number(v);
export default function RunAnalyzer({car,runs,onRunsChanged}:Props) {
  const [label,setLabel]=useState(''); const [launchRpm,setLaunchRpm]=useState(''); const [launchFeedback,setLaunchFeedback]=useState<''|'spin'|'good'|'wheelie'|'weak'>(''); const [finalTime,setFinalTime]=useState(''); const [vmax,setVmax]=useState(''); const [arrivalRpm,setArrivalRpm]=useState('');
  const [shifts,setShifts]=useState<ShiftPoint[]>([]); const [performanceMetrics,setPerformanceMetrics]=useState<{zero_to_100_s:number|null;zero_to_160_s:number|null;sixty_ft_s:number|null;quarter_mile_s:number|null;half_mile_s:number|null}>({zero_to_100_s:null,zero_to_160_s:null,sixty_ft_s:null,quarter_mile_s:null,half_mile_s:null}); const [notice,setNotice]=useState(''); const [saving,setSaving]=useState(false); const [deletingRunId,setDeletingRunId]=useState<string|null>(null); const [expandedSnapshots,setExpandedSnapshots]=useState<string[]>([]); const [runView,setRunView]=useState<'history'|'form'|'paste'>('history');
  const carRuns=car?runs.filter(r=>r.car_id===car.id):[];
  const nextRunLabel=car ? `${car.name} ${carRuns.length+1}` : '';
  useEffect(()=>{
    const defaults=car ? Array.from({length:Math.max(0,car.gears_count-1)},(_,i)=>({gear:i+1,time_s:0,speed_kmh:0,rpm:0})) : [];
    const defaultLabel=car ? `${car.name} ${runs.filter(r=>r.car_id===car.id).length+1}` : '';
    setLabel(defaultLabel); setShifts(defaults); setNotice('');
    if(car) {
      try {
        const saved=sessionStorage.getItem('nitronation-run-draft:'+car.id);
        if(saved) {
          const draft=JSON.parse(saved);
          setLabel(typeof draft.label==='string'?draft.label:defaultLabel);
          setLaunchRpm(typeof draft.launchRpm==='string'?draft.launchRpm:'');
          setLaunchFeedback(['spin','good','wheelie','weak'].includes(draft.launchFeedback)?draft.launchFeedback:'');
          setFinalTime(typeof draft.finalTime==='string'?draft.finalTime:'');
          setVmax(typeof draft.vmax==='string'?draft.vmax:'');
          setArrivalRpm(typeof draft.arrivalRpm==='string'?draft.arrivalRpm:'');
          setPerformanceMetrics(draft.performanceMetrics??{zero_to_100_s:null,zero_to_160_s:null,sixty_ft_s:null,quarter_mile_s:null,half_mile_s:null});
          if(Array.isArray(draft.shifts)) setShifts(defaults.map((point,index)=>({...point,...(draft.shifts[index]??{}),gear:index+1})));
        }
      } catch { sessionStorage.removeItem('nitronation-run-draft:'+car.id); }
    }
  },[car?.id,car?.name,car?.gears_count]);
  useEffect(()=>{
    if(!car) return;
    try { sessionStorage.setItem('nitronation-run-draft:'+car.id,JSON.stringify({label,launchRpm,launchFeedback,finalTime,vmax,arrivalRpm,shifts,performanceMetrics})); }
    catch { /* Le formulaire reste utilisable même si le stockage du navigateur est indisponible. */ }
  },[car?.id,label,launchRpm,launchFeedback,finalTime,vmax,arrivalRpm,shifts,performanceMetrics]);
  function updateShift(i:number,key:keyof ShiftPoint,value:string){setShifts(s=>s.map((p,j)=>j===i?{...p,[key]:value===''?0:Number(value)}:p));}
  function applyOcr(values:OcrMetrics){
    if(values.finalTime!=null)setFinalTime(String(values.finalTime));
    if(values.vmax!=null)setVmax(String(values.vmax));
    if(values.launchRpm!=null)setLaunchRpm(String(Math.round(values.launchRpm)));
    if(values.shifts?.length)setShifts(current=>current.map((point,index)=>{const found=values.shifts?.[index];return found?{...point,time_s:found.time_s,speed_kmh:found.speed_kmh,rpm:Math.round(found.rpm)}:point;}));
    setPerformanceMetrics({zero_to_100_s:values.zeroTo100??null,zero_to_160_s:values.zeroTo160??null,sixty_ft_s:values.sixtyFt??null,quarter_mile_s:values.quarterMile??null,half_mile_s:values.halfMile??null});
    setNotice('Les tableaux ont prérempli les champs. Ajoute le régime à l’arrivée et le comportement au départ, puis vérifie avant d’enregistrer.');
    setRunView('form');
  }
  async function deleteRun(run: Run) {
    if (!window.confirm(`Supprimer définitivement le run « ${run.label || 'Sans nom'} » ?`)) return;
    setDeletingRunId(run.id);
    setNotice('');
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Ta session a expiré. Reconnecte-toi avant de supprimer.');
      // La clé étrangère run_shifts_run_owner_fk supprime automatiquement les passages
      // liés au run. Une seule suppression évite une opération intermédiaire inutile.
      const { error: runError } = await supabase
        .from('runs')
        .delete()
        .eq('id', run.id)
        .eq('user_id', user.id);
      if (runError) throw new Error(`Suppression refusée par la base : ${runError.message}`);

      // PostgREST peut répondre sans représentation de la ligne supprimée.
      // On vérifie donc séparément que le run n'existe réellement plus.
      const { data: remainingRun, error: verifyError } = await supabase
        .from('runs')
        .select('id')
        .eq('id', run.id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (verifyError) throw new Error(`Suppression envoyée, mais vérification impossible : ${verifyError.message}`);
      if (remainingRun) {
        throw new Error('Supabase n’a supprimé aucune ligne. Vérifie que tu es connecté au compte propriétaire de ce run.');
      }
      setNotice(`Run « ${run.label || 'Sans nom'} » supprimé.`);
      await onRunsChanged();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Impossible de supprimer ce run.');
    } finally {
      setDeletingRunId(null);
    }
  }
  async function saveRun() {
    setNotice('');
    if (!car) { setNotice('Sélectionne une voiture avant d’enregistrer un run.'); return; }
    const finalTimeValue = numberOrNull(finalTime);
    const vmaxValue = numberOrNull(vmax);
    const arrivalValue = numberOrNull(arrivalRpm);
    const launchValue = numberOrNull(launchRpm);
    if (finalTimeValue == null || !Number.isFinite(finalTimeValue) || finalTimeValue <= 0) {
      setNotice('Renseigne un temps au mile valide et supérieur à zéro.'); return;
    }
    if (vmaxValue == null || !Number.isFinite(vmaxValue) || vmaxValue <= 0) {
      setNotice('Renseigne la Vmax réellement affichée par le jeu.'); return;
    }
    if (arrivalValue == null || !Number.isFinite(arrivalValue) || arrivalValue <= 0) {
      setNotice('Renseigne le régime réel à l’arrivée au mile.'); return;
    }
    if (!launchFeedback) { setNotice('Indique le comportement observé au départ : patine, bon, cabré ou manque d’accélération.'); return; }
    if (launchValue != null && (!Number.isFinite(launchValue) || launchValue <= 0)) {
      setNotice('Le régime de lancement doit être supérieur à zéro.'); return;
    }
    if (shifts.length > Math.max(0, car.gears_count - 1)) {
      setNotice('Le nombre de passages dépasse le nombre de rapports de cette voiture.'); return;
    }
    if (shifts.some(s => !Number.isFinite(s.time_s) || s.time_s <= 0 || !Number.isFinite(s.speed_kmh) || s.speed_kmh <= 0 || !Number.isFinite(s.rpm ?? 0) || (s.rpm ?? 0) <= 0)) {
      setNotice('Complète le temps, la vitesse et le régime réel de chaque passage.'); return;
    }

    setSaving(true);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Ta session a expiré. Reconnecte-toi avant d’enregistrer.');
      const ratios = Array.from({ length: 9 }, (_, i) => {
        const value = car.ratios?.[i];
        return value != null && Number.isFinite(value) ? value : null;
      });
      const snapshot = {
        name: car.name,
        category: car.category ?? 'series',
        class_code: car.class_code ?? null,
        power_kw: car.power_kw,
        torque_nm: car.torque_nm,
        power_curve: car.power_curve ?? [],
        gears_count: car.gears_count,
        reference_speed_1st_kmh: car.reference_speed_1st_kmh ?? null,
        final_drive: car.final_drive,
        ratios,
        torque_curve: car.torque_curve ?? [],
        max_ecu_rpm: car.max_ecu_rpm ?? null,
        shift_time_ms: car.shift_time_ms,
        wheel_diameter_in: car.wheel_diameter_in,
        mass_kg: car.mass_kg ?? null,
        grip_rating: car.grip_rating ?? null
      };
      const runPayload = {
        user_id: user.id,
        performance_metrics: performanceMetrics,
        car_id: car.id,
        label: label.trim() || nextRunLabel,
        launch_rpm: launchValue,
        launch_feedback: launchFeedback,
        final_time_s: finalTimeValue,
        vmax_kmh: vmaxValue,
        arrival_rpm: arrivalValue,
        gears_count: car.gears_count,
        final_drive: car.final_drive,
        ratios,
        shifts: shifts.map(s => ({ gear: s.gear, time_s: s.time_s, speed_kmh: s.speed_kmh, rpm: s.rpm ?? null })),
        car_snapshot: snapshot
      };
      const { data: savedRun, error: runError } = await supabase.from('runs').insert(runPayload).select('*').single();
      if (runError) throw runError;
      if (shifts.length) {
        const shiftRows = shifts.map((s, i) => ({
          user_id: user.id,
          run_id: savedRun.id,
          shift_index: i + 1,
          from_gear: s.gear,
          to_gear: s.gear + 1,
          elapsed_time_s: s.time_s,
          speed_kmh: s.speed_kmh,
          rpm: s.rpm ?? null
        }));
        const { error: shiftsError } = await supabase.from('run_shifts').insert(shiftRows);
        if (shiftsError) {
          setNotice(`Run enregistré, mais les lignes détaillées de passages n’ont pas pu être indexées : ${shiftsError.message}. Les mesures restent conservées dans le run.`);
        } else {
          setNotice('Run enregistré avec succès, instantané complet de la voiture conservé.');
        }
      } else {
        setNotice('Run enregistré avec succès, instantané complet de la voiture conservé.');
      }
      await onRunsChanged();
      setLabel(`${car.name} ${carRuns.length+2}`); setPerformanceMetrics({zero_to_100_s:null,zero_to_160_s:null,sixty_ft_s:null,quarter_mile_s:null,half_mile_s:null}); setLaunchRpm(''); setLaunchFeedback(''); setFinalTime(''); setVmax(''); setArrivalRpm(''); setShifts(Array.from({length:Math.max(0,car.gears_count-1)},(_,i)=>({gear:i+1,time_s:0,speed_kmh:0,rpm:0})));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Impossible d’enregistrer ce run.');
    } finally {
      setSaving(false);
    }
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap gap-2 rounded-xl border border-zinc-800 bg-zinc-900 p-2">
      <button type="button" onClick={()=>setRunView("history")} className={"rounded-lg px-4 py-2 text-sm font-semibold "+(runView==="history"?"bg-orange-500 text-zinc-950":"text-zinc-300 hover:bg-zinc-800")}>Historique des runs</button>
      <button type="button" onClick={()=>setRunView("form")} className={"rounded-lg px-4 py-2 text-sm font-semibold "+(runView==="form"?"bg-orange-500 text-zinc-950":"text-zinc-300 hover:bg-zinc-800")}>+ Nouveau run</button>
      <button type="button" onClick={()=>setRunView("paste")} className={"rounded-lg px-4 py-2 text-sm font-semibold "+(runView==="paste"?"bg-sky-500 text-zinc-950":"text-zinc-300 hover:bg-zinc-800")}>Coller les tableaux</button>
    </div>
    {runView==="paste" ? <OcrImport gearsCount={car?.gears_count ?? 4} onExtract={applyOcr} /> : runView==="history" ? (
    <section className="space-y-3"><h2 className="font-semibold text-lg">Historique des runs{car?` — ${car.name}`:''}</h2>{carRuns.length===0?<p className="text-sm text-zinc-500">Aucun run enregistré pour cette voiture.</p>:carRuns.slice().reverse().map(run=><article key={run.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-3"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{run.label}</h3><button type="button" onClick={()=>deleteRun(run)} disabled={deletingRunId!==null} className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/70 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950/50 disabled:opacity-40" aria-label={`Supprimer le run ${run.label}`}><Trash2 className="w-3.5 h-3.5"/>{deletingRunId===run.id?'Suppression…':'Supprimer'}</button></div><div className="grid grid-cols-2 md:grid-cols-4 gap-3"><Metric icon={<Timer className="w-4 h-4"/>} title="Temps au mile" value={run.final_time_s!=null?`${run.final_time_s} s`:'—'}/><Metric icon={<Gauge className="w-4 h-4"/>} title="Vmax réelle" value={run.vmax_kmh!=null?`${run.vmax_kmh} km/h`:'—'}/><Metric icon={<Flag className="w-4 h-4"/>} title="Régime à l’arrivée" value={run.arrival_rpm!=null?`${run.arrival_rpm} tr/min`:'Non renseigné'}/><Metric icon={<Gauge className="w-4 h-4"/>} title="Régime de lancement" value={run.launch_rpm!=null?`${run.launch_rpm} tr/min`:'Non renseigné'}/><Metric icon={<Flag className="w-4 h-4"/>} title="Comportement au départ" value={run.launch_feedback==='spin'?'Patine':run.launch_feedback==='good'?'Bon':run.launch_feedback==='wheelie'?'Cabré':run.launch_feedback==='weak'?'Manque d’accélération':'Non renseigné'}/></div>{run.performance_metrics && <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs text-zinc-300"><Metric icon={<Timer className="w-4 h-4"/>} title="0–100 km/h" value={run.performance_metrics.zero_to_100_s!=null?`${run.performance_metrics.zero_to_100_s} s`:'—'}/><Metric icon={<Timer className="w-4 h-4"/>} title="0–160 km/h" value={run.performance_metrics.zero_to_160_s!=null?`${run.performance_metrics.zero_to_160_s} s`:'—'}/><Metric icon={<Timer className="w-4 h-4"/>} title="60 ft" value={run.performance_metrics.sixty_ft_s!=null?`${run.performance_metrics.sixty_ft_s} s`:'—'}/><Metric icon={<Timer className="w-4 h-4"/>} title="1/4 mile" value={run.performance_metrics.quarter_mile_s!=null?`${run.performance_metrics.quarter_mile_s} s`:'—'}/><Metric icon={<Timer className="w-4 h-4"/>} title="1/2 mile" value={run.performance_metrics.half_mile_s!=null?`${run.performance_metrics.half_mile_s} s`:'—'}/></div>}{(() => {
        const snap = run.car_snapshot as (Partial<Car> & { gears_count?: number; ratios?: (number|null)[]; final_drive?: number|null }) | null;
        const count = Number(snap?.gears_count ?? run.gears_count ?? 0);
        const ratios = Array.isArray(snap?.ratios) ? snap.ratios : (Array.isArray(run.ratios) ? run.ratios : []);
        const rf = snap?.final_drive ?? run.final_drive;
        const complete = !!snap && Number.isInteger(count) && count > 0 && Number(rf) > 0 && ratios.slice(0, count).length === count && ratios.slice(0, count).every(value => value != null && Number(value) > 0);
        const expanded = expandedSnapshots.includes(run.id);
        const fmt = (value: unknown, digits=3) => value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');
        return <div className="space-y-3">
          <button type="button" onClick={()=>setExpandedSnapshots(current=>expanded?current.filter(id=>id!==run.id):[...current,run.id])} aria-expanded={expanded} className={`w-full flex items-center justify-between gap-3 text-left text-xs ${complete?'text-emerald-400':'text-amber-400'} hover:text-white`}>
            <span>Instantané moteur/transmission : {complete ? 'complet' : 'incomplet — rapports ou rapport final manquants'}</span>
            <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${expanded?'rotate-180':''}`}/>
          </button>
          {expanded && <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-4 space-y-4">
            <div>
              <h4 className="text-sm font-semibold mb-2">Transmission enregistrée pour ce run</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Rapport final (RF)" value={fmt(rf)}/>
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Nombre de rapports" value={String(count||'—')}/>
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Vitesse de référence 1ʳᵉ" value={snap?.reference_speed_1st_kmh!=null?fmt(snap.reference_speed_1st_kmh,1)+' km/h':'—'}/>
                <Metric icon={<Timer className="w-4 h-4"/>} title="Coupure" value={snap?.shift_time_ms!=null?fmt(snap.shift_time_ms,0)+' ms':'—'}/>
              </div>
              <div className="flex flex-wrap gap-2 mt-3">{ratios.slice(0,count).map((value,index)=><span key={index} className="rounded-md bg-zinc-800 px-3 py-2 text-sm"><span className="text-zinc-500">{index+1}{index===0?'ʳᵉ':'ᵉ'}</span> <b className="font-mono text-sky-300">{fmt(value)}</b></span>)}</div>
            </div>
            <div>
              <h4 className="text-sm font-semibold mb-2">Caractéristiques moteur enregistrées</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Puissance" value={snap?.power_kw!=null?fmt(snap.power_kw,1)+' kW':'—'}/>
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Couple" value={snap?.torque_nm!=null?fmt(snap.torque_nm,1)+' Nm':'—'}/>
                <Metric icon={<Activity className="w-4 h-4"/>} title="Rupteur ECU" value={snap?.max_ecu_rpm!=null?fmt(snap.max_ecu_rpm,0)+' tr/min':'—'}/>
                <Metric icon={<Gauge className="w-4 h-4"/>} title="Poids" value={snap?.mass_kg!=null?fmt(snap.mass_kg,0)+' kg':'—'}/>
              </div>
            </div>
            {snap?.torque_curve?.length ? <div><h4 className="text-sm font-semibold mb-2">Courbe de couple</h4><div className="flex flex-wrap gap-2">{snap.torque_curve.map((point,index)=><span key={index} className="rounded-md bg-zinc-800 px-2 py-1 text-xs font-mono">{fmt(point.rpm,0)} tr/min · {fmt(point.nm,1)} Nm</span>)}</div></div>:null}
            {snap?.power_curve?.length ? <div><h4 className="text-sm font-semibold mb-2">Courbe de puissance</h4><div className="flex flex-wrap gap-2">{snap.power_curve.map((point,index)=><span key={index} className="rounded-md bg-zinc-800 px-2 py-1 text-xs font-mono">{fmt(point.rpm,0)} tr/min · {fmt(point.kw,1)} kW</span>)}</div></div>:null}
            {!snap && <p className="text-xs text-amber-400">Cet ancien run ne possède pas d’instantané moteur détaillé.</p>}
          </div>}
        </div>;
      })()}<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Temps</th><th>Vitesse</th><th>Régime réel</th></tr></thead><tbody>{run.shifts.map(s=><tr key={s.gear} className="border-b border-zinc-800/50"><td className="py-2 text-orange-400">{s.gear} → {s.gear+1}</td><td>{s.time_s} s</td><td>{s.speed_kmh} km/h</td><td>{s.rpm??'—'} tr/min</td></tr>)}</tbody></table></div></article>)}</section>
    ) : (
    <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
      <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-lg">Nouveau run{car? ` — ${car.name}`:''}</h2><p className="text-xs text-zinc-500 mt-1">Chaque essai conservera une photographie complète des réglages utilisés.</p></div><button onClick={()=>{setLabel(nextRunLabel);setLaunchRpm('');setLaunchFeedback('');setFinalTime('');setVmax('');setArrivalRpm('');setShifts(Array.from({length:Math.max(0,(car?.gears_count??1)-1)},(_,i)=>({gear:i+1,time_s:0,speed_kmh:0,rpm:0})));setNotice('');}} className="text-xs text-zinc-400 hover:text-white flex gap-1"><RotateCcw className="w-3 h-3"/> Réinitialiser</button></div>
      {!car&&<p className="text-sm text-amber-400">Choisis ou crée d’abord une voiture dans Réglages.</p>}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        <label className="text-sm text-zinc-400">Nom du run<input value={label} readOnly className={input+" text-zinc-200 opacity-90"}/></label>
        <label className="text-sm text-zinc-400">Régime de lancement (tr/min)<input type="number" step="10" value={launchRpm} onChange={e=>setLaunchRpm(e.target.value)} placeholder="Tours moteur au départ" className={input}/></label>
        <fieldset className="text-sm text-zinc-400"><legend>Comportement au départ</legend><div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-1">{([{value:'spin',label:'Patine'},{value:'good',label:'Bon'},{value:'wheelie',label:'Cabré'},{value:'weak',label:'Manque d’accélération'}] as const).map(option=><label key={option.value} className={`flex-1 text-center rounded-lg border px-3 py-2 cursor-pointer transition-colors ${launchFeedback===option.value?'border-orange-500 bg-orange-500/15 text-orange-300':'border-zinc-700 bg-zinc-800 hover:border-zinc-500'}`}><input type="radio" name="launch-feedback" value={option.value} checked={launchFeedback===option.value} onChange={()=>setLaunchFeedback(option.value)} className="sr-only"/>{option.label}</label>)}</div></fieldset>
        <label className="text-sm text-zinc-400">Temps final au mile (s)<input type="number" step="0.001" value={finalTime} onChange={e=>setFinalTime(e.target.value)} placeholder="Temps réellement affiché" className={input}/></label>
        <label className="text-sm text-zinc-400">Vitesse maximale — Vmax (km/h)<input type="number" step="0.1" value={vmax} onChange={e=>setVmax(e.target.value)} placeholder="Vmax affichée par le jeu" className={input}/></label>
        <label className="text-sm text-zinc-400">Régime réel à l’arrivée au mile (tr/min)<input type="number" step="10" value={arrivalRpm} onChange={e=>setArrivalRpm(e.target.value)} placeholder="Valeur au franchissement de la ligne" className={input}/></label>
      </div>
      <div className="space-y-3"><div><h3 className="font-medium">Mesures à chaque passage</h3><p className="text-xs text-zinc-500">Temps, vitesse et régime moteur réel relevés dans le jeu.</p></div>
        {shifts.length===0&&<p className="text-sm text-zinc-500">Sélectionne une voiture pour afficher ses passages.</p> }
        {shifts.map((s,i)=><div key={i} className="grid grid-cols-[minmax(65px,0.7fr)_1fr_1fr_1fr_auto] gap-2 items-end"><span className="text-sm text-orange-400 pb-2">{s.gear} → {s.gear+1}</span><label className="text-xs text-zinc-500">Temps (s)<input type="number" step="0.01" value={s.time_s||''} onChange={e=>updateShift(i,'time_s',e.target.value)} className={input}/></label><label className="text-xs text-zinc-500">Vitesse (km/h)<input type="number" step="0.1" value={s.speed_kmh||''} onChange={e=>updateShift(i,'speed_kmh',e.target.value)} className={input}/></label><label className="text-xs text-zinc-500">Régime réel<input type="number" step="10" value={s.rpm||''} onChange={e=>updateShift(i,'rpm',e.target.value)} className={input}/></label><button onClick={()=>setShifts(s=>s.filter((_,j)=>j!==i).map((p,j)=>({...p,gear:j+1})))} className="p-2 text-zinc-500 hover:text-red-400" aria-label="Supprimer"><Trash2 className="w-4 h-4"/></button></div>)}
      </div>
      <button onClick={saveRun} disabled={!car||saving} className="bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 px-6 text-sm">{saving?'Enregistrement…':'Enregistrer le run'}</button>
      {notice&&<p className="text-sm text-amber-400 flex gap-2"><CircleAlert className="w-4 h-4 shrink-0"/>{notice}</p>}
    </section>
    )}
  </div>;
}
function Metric({icon,title,value}:{icon:ReactNode;title:string;value:string}){return <div className="rounded-lg bg-zinc-800/60 p-3"><div className="flex items-center gap-2 text-xs text-zinc-400 mb-1">{icon}{title}</div><p className="font-mono font-semibold">{value}</p></div>}
