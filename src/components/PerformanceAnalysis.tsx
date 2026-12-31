import { useMemo, type ReactNode } from 'react';
import type { Car, Run, ShiftPoint } from '../lib/supabase';
import { optimizeCarSetup } from '../lib/optimizer';
import { BarChart3, Gauge, Flag, Timer, Trophy, TrendingUp, Settings2 } from 'lucide-react';

interface Props { car: Car | null; runs: Run[] }
const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const fmt = (value: number | null | undefined, digits = 3) =>
  value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');
const dateLabel = (value?: string) => value ? new Date(value).toLocaleString('fr-FR') : 'Date inconnue';

export default function PerformanceAnalysis({ car, runs }: Props) {
  const data = useMemo(() => {
    const rows = (car ? runs.filter(run => run.car_id === car.id) : [])
      .filter(run => run.final_time_s != null && Number.isFinite(Number(run.final_time_s)) && Number(run.final_time_s) > 0)
      .sort((a, b) => Number(a.final_time_s) - Number(b.final_time_s));
    const bestSpeed = rows.filter(run => run.vmax_kmh != null && Number.isFinite(Number(run.vmax_kmh)) && Number(run.vmax_kmh) > 0).sort((a, b) => Number(b.vmax_kmh) - Number(a.vmax_kmh))[0] ?? null;
    return { rows, best: rows[0] ?? null, bestSpeed, latest: [...rows].sort((a,b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())[0] ?? null };
  }, [car, runs]);

  if (!car) return <section className={panel}><h2 className="font-semibold text-lg">Analyse des performances</h2><p className="text-sm text-zinc-400 mt-2">Sélectionne une voiture pour analyser ses runs enregistrés.</p></section>;

  const { rows, best, bestSpeed, latest } = data;
  const delta = best && latest ? Number(latest.final_time_s) - Number(best.final_time_s) : null;
  const snapshot = best?.car_snapshot;
  const currentRatios = Array.isArray(car.ratios) ? car.ratios.slice(0, car.gears_count) : [];
  const bestRatios = Array.isArray(snapshot?.ratios) ? snapshot.ratios.slice(0, Number(snapshot?.gears_count ?? 0) || snapshot.ratios.length) : [];
  const sameRatios = currentRatios.length === bestRatios.length && currentRatios.every((value, index) => Math.abs(Number(value) - Number(bestRatios[index])) < 0.0005);
  const sameFinalDrive = car.final_drive != null && snapshot?.final_drive != null && Math.abs(Number(car.final_drive) - Number(snapshot.final_drive)) < 0.0005;
  const setupMatchesBest = sameRatios && sameFinalDrive && car.gears_count === Number(snapshot?.gears_count ?? car.gears_count);
  const ratios = Array.isArray(snapshot?.ratios) ? snapshot.ratios : [];
  const gearCount = Number(snapshot?.gears_count ?? 0);
  const shifts: ShiftPoint[] = Array.isArray(best?.shifts) ? best.shifts : [];
  const passageNumbers = [...new Set(rows.flatMap(run =>
    (Array.isArray(run.shifts) ? run.shifts : [])
      .filter(shift => Number.isFinite(Number(shift.gear)) && Number(shift.gear) > 0)
      .map(shift => Number(shift.gear))
  ))].sort((a, b) => a - b);

  return <div className="space-y-6">
    <section className={panel}>
      <div className="flex items-center gap-2"><BarChart3 className="w-5 h-5 text-orange-400"/><div><h2 className="font-semibold text-lg">Analyse des performances — {car.name}</h2><p className="text-xs text-zinc-500">Analyse basée uniquement sur les runs réellement enregistrés.</p></div></div>
      {rows.length === 0 ? <p className="text-sm text-zinc-400 mt-5">Aucun run avec un temps au mile valide pour cette voiture. Enregistre un run pour commencer l’analyse.</p> : <>
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mt-5">
          <Stat icon={<Trophy className="w-4 h-4"/>} label="Meilleur temps" value={`${fmt(Number(best!.final_time_s))} s`} detail={best!.label}/>
          <Stat icon={<Timer className="w-4 h-4"/>} label="Nombre de runs" value={String(rows.length)} detail="Avec temps au mile valide"/>
          <Stat icon={<Gauge className="w-4 h-4"/>} label="Meilleure vitesse d’arrivée" value={bestSpeed ? `${fmt(bestSpeed.vmax_kmh,1)} km/h` : '—'} detail={bestSpeed ? bestSpeed.label || 'Run sans nom' : 'Aucune mesure disponible'}/>
          <Stat icon={<TrendingUp className="w-4 h-4"/>} label="Dernier run vs record" value={delta == null ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta)} s`} detail={delta == null ? 'Pas de comparaison' : delta < 0.0005 ? 'Égal au meilleur temps' : delta > 0 ? 'Plus lent que le record' : 'Nouveau meilleur temps'} tone={delta != null && delta <= 0 ? 'good' : 'normal'}/>
        </div>
      </>}
    </section>

    {best && <>
      <section className={panel + " space-y-4"}>
        <div className="flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-400"/><h3 className="font-semibold">Configuration du meilleur run</h3></div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <Value label="Run" value={best.label || 'Sans nom'}/>
          <Value label="Date" value={dateLabel(best.created_at)}/>
          <Value label="Lancement" value={best.launch_rpm == null ? 'Non renseigné' : `${fmt(best.launch_rpm,0)} tr/min`}/>
          <Value label="Régime à l’arrivée" value={best.arrival_rpm == null ? 'Non renseigné' : `${fmt(best.arrival_rpm,0)} tr/min`}/>
          <Value label="Temps au mile" value={`${fmt(best.final_time_s)} s`}/>
          <Value label="Vmax" value={best.vmax_kmh == null ? 'Non renseignée' : `${fmt(best.vmax_kmh,1)} km/h`}/>
          <Value label="Rapport final (RF)" value={fmt(snapshot?.final_drive ?? null)}/>
          <Value label="Temps de coupure" value={snapshot?.shift_time_ms == null ? 'Non renseigné' : `${fmt(snapshot.shift_time_ms,0)} ms`}/>
        </div>
        {ratios.length > 0 && <div><p className="text-xs text-zinc-500 mb-2">Rapports utilisés lors de ce run</p><div className="flex flex-wrap gap-2">{ratios.slice(0, gearCount || ratios.length).map((ratio: number | null, i: number) => <span key={i} className="rounded-lg bg-zinc-800 px-3 py-2 text-sm"><span className="text-zinc-500">{i+1}{i===0?'er':'e'}</span> <b className="font-mono">{fmt(ratio)}</b></span>)}</div></div>}
        {!snapshot && <p className="text-xs text-amber-400">Cet ancien run ne contient pas d’instantané complet de la voiture.</p>}
      </section>

      <section className={panel + " space-y-3"}>
        <h3 className="font-semibold">Mesures de passage du meilleur run</h3>
        {shifts.length === 0 ? <p className="text-sm text-zinc-500">Aucune mesure de passage enregistrée pour ce run.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Temps</th><th>Vitesse</th><th>Régime</th></tr></thead><tbody>{shifts.map((shift,i)=><tr key={shift.gear ?? i} className="border-b border-zinc-800/60"><td className="py-2 text-orange-400">{shift.gear} → {shift.gear+1}</td><td>{fmt(shift.time_s,2)} s</td><td>{fmt(shift.speed_kmh,1)} km/h</td><td>{shift.rpm == null ? '—' : `${fmt(shift.rpm,0)} tr/min`}</td></tr>)}</tbody></table></div>}
      </section>
    </>}

    <section className={panel + " space-y-4"}>
      <div>
        <h3 className="font-semibold">Comparaison détaillée des passages</h3>
        <p className="text-xs text-zinc-500 mt-1">Pour chaque changement de rapport, compare le temps écoulé depuis le départ, la vitesse et le régime réellement relevés. Les runs restent identifiés avec leurs réglages propres.</p>
      </div>
      {passageNumbers.length === 0 ? <p className="text-sm text-zinc-500">Aucune mesure de passage disponible pour cette voiture.</p> : passageNumbers.map(gear => {
        const entries = rows.flatMap(run => {
          const shift = (Array.isArray(run.shifts) ? run.shifts : []).find(item => Number(item.gear) === gear);
          return shift ? [{ run, shift }] : [];
        });
        const times = entries.map(entry => Number(entry.shift.time_s)).filter(Number.isFinite);
        const minTime = times.length ? Math.min(...times) : null;
        const maxTime = times.length ? Math.max(...times) : null;
        return <div key={gear} className="rounded-lg border border-zinc-800 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-800/60 px-3 py-2">
            <h4 className="font-semibold text-orange-400">{gear} → {gear + 1}</h4>
            <span className="text-xs text-zinc-400">{entries.length} run{entries.length > 1 ? 's' : ''} avec cette mesure{minTime != null && maxTime != null ? ` · écart de ${fmt(maxTime - minTime, 2)} s entre les relevés` : ''}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[760px]">
              <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
                <th className="px-3 py-2">Run (classé par temps au mile)</th><th>Temps de course au passage</th><th>Vitesse</th><th>Accélération moyenne</th><th>Régime</th><th>RF</th><th>Rapport</th>
              </tr></thead>
              <tbody>{entries.map(({run, shift}) => {
                const runSnapshot = run.car_snapshot;
                const runRatios = Array.isArray(runSnapshot?.ratios) ? runSnapshot.ratios : [];
                const ratioFrom = runRatios[gear - 1];
                const ratioTo = runRatios[gear];
        
                return <tr key={run.id} className="border-b border-zinc-800/50 last:border-0">
                  <td className="px-3 py-2"><span className="font-medium">{run.label || 'Run sans nom'}</span><span className="block text-zinc-500 mt-0.5">{dateLabel(run.created_at)} · {fmt(run.final_time_s)} s au mile</span></td>
                  <td className={`font-mono `}>{fmt(shift.time_s, 2)} s</td>
                  <td className="font-mono">{fmt(shift.speed_kmh, 1)} km/h</td>
                  <td className="font-mono">{(() => {
                    const orderedShifts = (Array.isArray(run.shifts) ? run.shifts : [])
                      .filter(point => Number.isFinite(Number(point.time_s)) && Number.isFinite(Number(point.speed_kmh)))
                      .sort((a, b) => Number(a.time_s) - Number(b.time_s));
                    const currentIndex = orderedShifts.findIndex(point => point === shift || (Number(point.gear) === Number(shift.gear) && Number(point.time_s) === Number(shift.time_s)));
                    const previous = currentIndex > 0 ? orderedShifts[currentIndex - 1] : null;
                    const elapsed = Number(shift.time_s) - (previous ? Number(previous.time_s) : 0);
                    const previousSpeed = previous ? Number(previous.speed_kmh) : 0;
                    const acceleration = elapsed > 0
                      ? ((Number(shift.speed_kmh) - previousSpeed) / 3.6) / elapsed
                      : null;
                    return acceleration == null || !Number.isFinite(acceleration) ? '—' : `${fmt(acceleration, 2)} m/s²`;
                  })()}</td>
                  <td className="font-mono">{shift.rpm == null ? '—' : `${fmt(shift.rpm, 0)} tr/min`}</td>
                  <td className="font-mono">{fmt(runSnapshot?.final_drive ?? null)}</td>
                  <td className="font-mono">{ratioFrom == null || ratioTo == null ? '—' : `${fmt(ratioFrom)} → ${fmt(ratioTo)}`}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        </div>;
      })}
      <p className="text-xs text-zinc-500">Le temps indiqué est simplement le chronomètre total depuis le départ au moment du passage. Ce n’est pas la durée de coupure. Compare les mesures avec le temps final au mile et les réglages de chaque run.</p>
    </section>

    <section className={panel + " space-y-4"}>
      <div className="flex items-center gap-2"><TrendingUp className="w-5 h-5 text-emerald-400"/><h3 className="font-semibold">Nouvelle transmission — simulation complète du mile</h3></div>
      {!car ? <p className="text-sm text-zinc-500">Sélectionne une voiture.</p> : (() => {
        try {
          const proposal = optimizeCarSetup(car, runs);
          return <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <Value label="Rapport final (RF)" value={fmt(proposal.finalDrive)}/>
              <Value label="Lancement du run de référence" value={proposal.launchRpm == null ? '—' : `${fmt(proposal.launchRpm,0)} tr/min`}/>
              <Value label="Régime estimé à l’arrivée" value={proposal.arrivalRpm == null ? 'Non calculable sans mesure' : `${fmt(proposal.arrivalRpm,0)} tr/min`}/>
              <Value label="Temps simulé avec accélération corrigée" value={`${fmt(proposal.mileTime)} s`}/><Value label="Temps brut simulé" value={`${fmt(proposal.theoreticalTime)} s`}/><Value label="Vitesse estimée à l’arrivée" value={`${fmt(proposal.arrivalSpeedKmh,1)} km/h`}/><Value label="Rapport à l’arrivée" value={`${proposal.arrivalGear}e`}/>
            </div>
            <div>
              <p className="text-xs text-zinc-500 mb-2">Nouvelle boîte calculée par simulation (RF et rapports actifs)</p>
              <div className="flex flex-wrap gap-2">{proposal.gears.map((ratio, i) => <span key={i} className="rounded-lg bg-zinc-800 px-3 py-2 text-sm"><span className="text-zinc-500">{i+1}{i===0?'re':'e'}</span> <b className="font-mono">{fmt(ratio)}</b></span>)}</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Distance</th><th>Temps</th><th>Vitesse</th><th>Régime avant</th><th>Régime après</th><th>Coupure</th></tr></thead><tbody>
                {proposal.shifts.map(s => <tr key={s.gear} className="border-b border-zinc-800/60"><td className="py-2 text-orange-400">{s.gear} → {s.gear+1}</td><td>{fmt(s.distanceM,1)} m</td><td>{fmt(s.timeS)} s</td><td>{fmt(s.speedKmh,1)} km/h</td><td>{fmt(s.shiftRpm,0)} tr/min</td><td>{fmt(s.afterShiftRpm,0)} tr/min</td><td>{fmt(s.cutMs,0)} ms</td></tr>)}
              </tbody></table>
            </div>
            <div className="rounded-lg bg-zinc-800/50 p-3 text-xs text-zinc-300 space-y-2">
              <p className="font-semibold">Méthode et diagnostics{proposal.calibrationRun ? ` · calibré sur ${proposal.calibrationRun}` : ''}</p>
              {proposal.notes.map((note, i) => <p key={i}>• {note}</p>)}
              <p className="text-emerald-300">Le temps brut est calculé sans correction. Le temps corrigé est recalculé en appliquant le coefficient d’accélération issu des passages réellement mesurés : les vitesses, distances, temps et positions des changements de rapports sont donc tous recalculés. Le même coefficient est conservé pour chaque configuration testée.</p>
            </div>
          </>;
        } catch (error) {
          return <p className="text-sm text-amber-400">{error instanceof Error ? error.message : 'Données insuffisantes pour calculer une proposition.'}</p>;
        }
      })()}
    </section>

    <section className={panel + " space-y-3"}>
      <div className="flex items-center gap-2"><Settings2 className="w-5 h-5 text-orange-400"/><h3 className="font-semibold">Comparaison de tous les runs</h3></div>
      {rows.length === 0 ? <p className="text-sm text-zinc-500">Les résultats apparaîtront ici dès le premier run valide.</p> : <div className="overflow-x-auto"><table className="w-full text-sm min-w-[720px]"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Run</th><th>Date</th><th>Temps</th><th>Écart record</th><th>Vmax</th><th>Lancement</th><th>Arrivée</th></tr></thead><tbody>{rows.map((run,i)=>{const gap=Number(run.final_time_s)-Number(best!.final_time_s);return <tr key={run.id} className="border-b border-zinc-800/60"><td className="py-3">{i===0&&<span className="text-amber-400 mr-1">★</span>}{run.label || 'Run sans nom'}</td><td className="text-zinc-400">{dateLabel(run.created_at)}</td><td className="font-mono font-semibold">{fmt(run.final_time_s)} s</td><td className={gap<0.0005?'text-emerald-400':'text-zinc-400'}>{gap<0.0005?'Record':`+${fmt(gap)} s`}</td><td>{run.vmax_kmh==null?'—':`${fmt(run.vmax_kmh,1)} km/h`}</td><td>{run.launch_rpm==null?'—':fmt(run.launch_rpm,0)}</td><td>{run.arrival_rpm==null?'—':fmt(run.arrival_rpm,0)}</td></tr>})}</tbody></table></div>}
      <p className="text-xs text-zinc-500">Les écarts sont calculés par rapport au meilleur temps enregistré. Les données manquantes restent affichées comme telles ; aucune mesure n’est déduite.</p>
    </section>
  </div>;
}

function Stat({icon,label,value,detail,tone='normal'}:{icon:ReactNode;label:string;value:string;detail:string;tone?:'good'|'normal'}) {
  return <div className="rounded-lg bg-zinc-800/60 p-3"><div className="flex items-center gap-2 text-xs text-zinc-400 mb-2">{icon}{label}</div><p className={`text-xl font-bold font-mono ${tone==='good'?'text-emerald-400':''}`}>{value}</p><p className="text-xs text-zinc-500 mt-1 truncate">{detail}</p></div>;
}
function Value({label,value}:{label:string;value:string}) { return <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500 mb-1">{label}</p><p className="font-medium break-words">{value}</p></div>; }
