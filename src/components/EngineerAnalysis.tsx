import type { Car, Run } from '../lib/supabase';
import { optimizeCarSetup } from '../lib/optimizer';
import { Activity } from 'lucide-react';

interface Props { car: Car | null; runs: Run[] }
const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const fmt = (value: number | null | undefined, digits = 3) =>
  value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');

export default function EngineerAnalysis({ car, runs }: Props) {
  if (!car) return <section className={panel}><h2 className="font-semibold text-lg">Analyse de l’ingénieur</h2><p className="text-sm text-zinc-400 mt-2">Sélectionne une voiture pour lancer l’analyse.</p></section>;
  try {
    const proposal = optimizeCarSetup(car, runs);
    return <div className="space-y-6"><section className={panel}>
      <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-400"/><div><h2 className="font-semibold text-lg">Analyse de l’ingénieur — {car.name}</h2><p className="text-xs text-zinc-500">Simulation technique de la transmission sur 1 mile.</p></div></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm mt-5">
        <Value label="Rapport final (RF)" value={fmt(proposal.finalDrive)}/>
        <Value label="Lancement du run de référence" value={proposal.launchRpm == null ? '—' : `${fmt(proposal.launchRpm,0)} tr/min`}/>
        <Value label="Régime estimé à l’arrivée" value={proposal.arrivalRpm == null ? 'Non calculable sans mesure' : `${fmt(proposal.arrivalRpm,0)} tr/min`}/>
        <Value label="Temps simulé avec accélération corrigée" value={`${fmt(proposal.mileTime)} s`}/>
        <Value label="Temps brut simulé" value={`${fmt(proposal.theoreticalTime)} s`}/>
        <Value label="Vitesse estimée à l’arrivée" value={`${fmt(proposal.arrivalSpeedKmh,1)} km/h`}/>
        <Value label="Rapport à l’arrivée" value={`${proposal.arrivalGear}e`}/>
      </div>
      <div className="mt-4"><p className="text-xs text-zinc-500 mb-2">Nouvelle boîte calculée par simulation (RF et rapports actifs)</p><div className="flex flex-wrap gap-2">{proposal.gears.map((ratio, i) => <span key={i} className="rounded-lg bg-zinc-800 px-3 py-2 text-sm"><span className="text-zinc-500">{i+1}{i===0?'re':'e'}</span> <b className="font-mono">{fmt(ratio)}</b></span>)}</div></div>
      <div className="overflow-x-auto mt-4"><table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Distance</th><th>Temps</th><th>Vitesse</th><th>Régime avant</th><th>Régime après</th><th>Coupure</th></tr></thead><tbody>{proposal.shifts.map(s => <tr key={s.gear} className="border-b border-zinc-800/60"><td className="py-2 text-orange-400">{s.gear} → {s.gear+1}</td><td>{fmt(s.distanceM,1)} m</td><td>{fmt(s.timeS)} s</td><td>{fmt(s.speedKmh,1)} km/h</td><td>{fmt(s.shiftRpm,0)} tr/min</td><td>{fmt(s.afterShiftRpm,0)} tr/min</td><td>{fmt(s.cutMs,0)} ms</td></tr>)}</tbody></table></div>
      <div className="rounded-lg bg-zinc-800/50 p-3 text-xs text-zinc-300 space-y-2 mt-4">
        <p className="font-semibold">Comment lire les changements de rapport</p>
        <p>Le calculateur compare la poussée disponible dans le rapport actuel avec celle que donnerait le rapport suivant, à la même vitesse. Il cherche le régime où passer le rapport devient plus intéressant pour continuer à accélérer.</p>
        <p><b>Exemple :</b> si la 3e pousse encore plus fort que la 4e, il reste en 3e. Dès que la 4e peut fournir autant ou davantage de poussée, le passage devient intéressant.</p>
        <p className="text-amber-300">Cette recherche ne cherche pas directement à respecter la plage optimale min/max de la fiche voiture. Elle se base sur les courbes moteur et les forces calculées. C’est un point à revoir si l’on veut que cette plage guide les passages.</p>
        <p className="font-semibold pt-1">Méthode et diagnostics{proposal.calibrationRun ? ` · calibré sur ${proposal.calibrationRun}` : ''}</p>
        {proposal.notes.map((note, i) => <p key={i}>• {note}</p>)}
        <p className="text-emerald-300">Le temps brut est calculé sans correction. Le temps corrigé applique le coefficient d’accélération déduit des passages réellement mesurés. Les vitesses, distances, temps et positions des changements sont recalculés pour chaque configuration.</p>
      </div>
    </section></div>;
  } catch (error) {
    return <section className={panel}><p className="text-sm text-amber-400">{error instanceof Error ? error.message : 'Données insuffisantes pour calculer une proposition.'}</p></section>;
  }
}
function Value({label,value}:{label:string;value:string}) { return <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500 mb-1">{label}</p><p className="font-medium break-words">{value}</p></div>; }
