import { useEffect, useMemo, useState } from 'react';
import type { Car, Run } from '../lib/supabase';
import { Activity, Gauge, Timer, Calculator } from 'lucide-react';

interface Props { car: Car | null; runs: Run[] }
const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const field = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const fmt = (value: number | null | undefined, digits = 3) =>
  value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');
const storageKey = (carId: string) => `nitronation-simulation-calibration-${carId}`;

export default function TheoreticalRun({ car, runs }: Props) {
  const realRuns = useMemo(() => (car ? runs.filter(run =>
    run.car_id === car.id && run.final_time_s != null &&
    Number.isFinite(Number(run.final_time_s)) && Number(run.final_time_s) > 0
  ).sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()) : []), [car, runs]);

  const [theoreticalTime, setTheoreticalTime] = useState('');
  const [calibrationRunId, setCalibrationRunId] = useState('');

  useEffect(() => {
    if (!car) { setTheoreticalTime(''); setCalibrationRunId(''); return; }
    try {
      const saved = localStorage.getItem(storageKey(car.id));
      const parsed = saved ? JSON.parse(saved) : null;
      setTheoreticalTime(parsed?.theoreticalTime ?? '');
      setCalibrationRunId(parsed?.calibrationRunId ?? '');
    } catch {
      setTheoreticalTime('');
      setCalibrationRunId('');
    }
  }, [car?.id]);

  useEffect(() => {
    if (!car) return;
    localStorage.setItem(storageKey(car.id), JSON.stringify({ theoreticalTime, calibrationRunId }));
  }, [car?.id, theoreticalTime, calibrationRunId]);

  const selectedRun = realRuns.find(run => run.id === calibrationRunId) ?? realRuns[0] ?? null;
  const simulated = Number(theoreticalTime);
  const actual = selectedRun?.final_time_s == null ? NaN : Number(selectedRun.final_time_s);
  const coefficient = simulated > 0 && Number.isFinite(actual) && actual > 0 ? actual / simulated : null;
  const calibratedTime = coefficient == null ? null : simulated * coefficient;

  if (!car) return <section className={panel}><h2 className="font-semibold text-lg">Simulation du mile</h2><p className="text-sm text-zinc-400 mt-2">Sélectionne une voiture pour afficher sa simulation et ses runs réels.</p></section>;

  return <div className="space-y-6">
    <section className={panel + " space-y-4"}>
      <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-orange-400"/><div><h2 className="font-semibold text-lg">Run théorique — {car.name}</h2><p className="text-xs text-zinc-500">Simulation sur 1 609 mètres · modèle physique en préparation</p></div></div>
      <div className="rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-4 space-y-3">
        <p className="text-sm text-zinc-300">Le calcul du parcours (distance, accélération, vitesse et passages) n'est pas encore branché. En attendant, tu peux saisir le temps issu d'un calcul théorique pour vérifier le coefficient unique avec un run réel.</p>
        <label className="block text-sm text-zinc-400">Temps théorique simulé (secondes)
          <input type="number" min="0" step="0.001" value={theoreticalTime} onChange={event => setTheoreticalTime(event.target.value)} placeholder="Ex. : temps calculé par le futur simulateur" className={field + " mt-1"}/>
        </label>
        <div className="grid sm:grid-cols-3 gap-3">
          <Metric icon={<Timer className="w-4 h-4"/>} label="Temps théorique" value={simulated > 0 ? `${fmt(simulated)} s` : 'En attente'}/>
          <Metric icon={<Gauge className="w-4 h-4"/>} label="Temps réel de référence" value={selectedRun ? `${fmt(actual)} s` : 'Aucun run'}/>
          <Metric icon={<Calculator className="w-4 h-4"/>} label="Coefficient unique" value={coefficient == null ? '—' : fmt(coefficient, 5)}/>
        </div>
        {coefficient != null && <div className="rounded-lg bg-emerald-950/40 border border-emerald-900 p-3 text-sm">
          <p className="text-emerald-300 font-medium">Temps corrigé : {fmt(calibratedTime)} s</p>
          <p className="text-xs text-zinc-400 mt-1">Formule : temps réel du run sélectionné ÷ temps théorique, puis temps théorique × coefficient. Avec ce run de référence, le temps corrigé retrouve son temps réel.</p>
        </div>}
      </div>
      <label className="block text-sm text-zinc-400">Run réel utilisé pour calculer le coefficient
        <select value={selectedRun?.id ?? ''} onChange={event => setCalibrationRunId(event.target.value)} className={field + " mt-1"} disabled={realRuns.length === 0}>
          {realRuns.length === 0 ? <option value="">Aucun run réel enregistré</option> : realRuns.map(run => <option key={run.id} value={run.id}>{run.label || 'Run sans nom'} · {fmt(run.final_time_s)} s · {run.created_at ? new Date(run.created_at).toLocaleDateString('fr-FR') : 'date inconnue'}</option>)}
        </select>
      </label>
    </section>

    <section className={panel + " space-y-3"}>
      <div><h3 className="font-semibold">Runs réels</h3><p className="text-xs text-zinc-500 mt-1">Historique mesuré dans le jeu. Ces données ne sont jamais remplacées par les estimations.</p></div>
      {realRuns.length === 0 ? <p className="text-sm text-zinc-500">Aucun run réel avec un temps au mile valide pour cette voiture.</p> : <div className="overflow-x-auto"><table className="w-full text-sm min-w-[620px]"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Run</th><th>Temps au mile</th><th>Vmax</th><th>Régime arrivée</th><th>Passages</th></tr></thead><tbody>{realRuns.map(run => <tr key={run.id} className="border-b border-zinc-800/60"><td className="py-2"><span className="font-medium">{run.label || 'Run sans nom'}</span><span className="block text-xs text-zinc-500">{run.created_at ? new Date(run.created_at).toLocaleString('fr-FR') : 'Date inconnue'}</span></td><td className="font-mono">{fmt(run.final_time_s)} s</td><td className="font-mono">{run.vmax_kmh == null ? '—' : `${fmt(run.vmax_kmh, 1)} km/h`}</td><td className="font-mono">{run.arrival_rpm == null ? '—' : `${fmt(run.arrival_rpm, 0)} tr/min`}</td><td className="font-mono">{Array.isArray(run.shifts) ? run.shifts.length : 0}</td></tr>)}</tbody></table></div>}
    </section>
    <p className="text-xs text-zinc-500">Le coefficient est unique et propre à cette voiture sur cet écran. Pour le moment, le temps théorique est saisi manuellement ; il sera alimenté automatiquement lorsque le simulateur du mile sera développé. Les réglages sont conservés dans ce navigateur.</p>
  </div>;
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <div className="rounded-lg bg-zinc-800/70 p-3"><div className="flex items-center gap-2 text-xs text-zinc-400">{icon}{label}</div><p className="font-mono text-lg mt-1">{value}</p></div>;
}
