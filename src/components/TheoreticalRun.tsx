import { useMemo } from 'react';
import type { Car, Run, ShiftPoint } from '../lib/supabase';
import { Activity, Flag, Gauge, Trophy } from 'lucide-react';

interface Props { car: Car | null; runs: Run[] }

const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const fmt = (value: number | null | undefined, digits = 3) =>
  value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');

export default function TheoreticalRun({ car, runs }: Props) {
  const bestRun = useMemo(() => {
    if (!car) return null;
    return runs
      .filter(run => run.car_id === car.id && run.final_time_s != null &&
        Number.isFinite(Number(run.final_time_s)) && Number(run.final_time_s) > 0)
      .sort((a, b) => Number(a.final_time_s) - Number(b.final_time_s))[0] ?? null;
  }, [car, runs]);

  const shifts: ShiftPoint[] = useMemo(() =>
    Array.isArray(bestRun?.shifts)
      ? [...bestRun.shifts].filter(shift => Number.isFinite(Number(shift.time_s)) && Number(shift.time_s) > 0)
          .sort((a, b) => a.gear - b.gear)
      : [], [bestRun]);

  if (!car) {
    return <section className={panel}>
      <h2 className="font-semibold text-lg">Simulation du mile</h2>
      <p className="mt-2 text-sm text-zinc-400">Sélectionne une voiture pour afficher ses repères de course.</p>
    </section>;
  }

  return <div className="space-y-6">
    <section className={panel + " space-y-5 overflow-hidden"}>
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/15 text-orange-400">
          <Activity className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Simulation du mile — {car.name}</h2>
          <p className="text-xs text-zinc-500">Repères visuels de la course · données issues des runs enregistrés</p>
        </div>
      </div>

      {!bestRun ? <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-950/50 p-8 text-center">
        <Flag className="mx-auto mb-3 h-8 w-8 text-zinc-600" />
        <p className="font-medium text-zinc-300">Aucun temps au mile enregistré</p>
        <p className="mt-1 text-sm text-zinc-500">Enregistre un run pour afficher les temps de passage et le meilleur temps.</p>
      </div> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Run de référence · meilleur temps</p>
            <p className="truncate text-sm font-semibold text-zinc-200">{bestRun.label || 'Run sans nom'}</p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Trophy className="h-3.5 w-3.5" /> Record
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-gradient-to-b from-zinc-950 to-zinc-900/70 p-4 sm:p-6">
          <div className="relative px-2 pb-2 pt-8">
            <div className="absolute left-1/2 top-0 z-10 flex -translate-x-1/2 flex-col items-center">
              <span className="whitespace-nowrap rounded-md border border-sky-400/30 bg-sky-400/10 px-2.5 py-1 text-[11px] font-bold tracking-wide text-sky-300">½ MILE</span>
              <span className="h-[5.25rem] border-l-2 border-dashed border-sky-400/70" />
            </div>

            <div className="relative mt-8 h-14 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800/80">
              <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-zinc-600" />
              <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-between px-3">
                {Array.from({ length: 17 }, (_, i) => <span key={i} className="h-3 w-px bg-zinc-500/70" />)}
              </div>
              <div className="absolute left-0 top-0 h-full w-1 bg-emerald-400" />
              <div className="absolute right-0 top-0 h-full w-1 bg-orange-400" />
              <div className="absolute left-1/2 top-0 h-full w-px bg-sky-300/60" />
              {shifts.map(shift => {
                // Les temps de passage sont des temps écoulés depuis le départ :
                // leur position doit donc être proportionnelle au temps total du mile.
                const totalTime = Number(bestRun.final_time_s);
                const x = Math.max(0, Math.min(100, (Number(shift.time_s) / totalTime) * 100));
                return <div key={shift.gear} className="absolute top-1/2 z-[2] -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%` }}>
                  <span className="block h-5 w-5 rounded-full border-[3px] border-zinc-950 bg-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.65)]" title={`${shift.gear}→${shift.gear + 1} · ${fmt(shift.time_s)} s`} />
                </div>;
              })}
              <div className="absolute left-0 top-1/2 z-[3] h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-zinc-950 bg-emerald-400" />
              <div className="absolute right-0 top-1/2 z-[3] h-4 w-4 translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-zinc-950 bg-orange-400" />
            </div>

            <div className="mt-3 flex items-start justify-between gap-3 text-xs">
              <div className="text-left"><p className="font-bold tracking-wide text-emerald-300">DÉPART</p><p className="text-zinc-500">0 m</p></div>
              <div className="-translate-x-1/2 text-center"><p className="font-bold tracking-wide text-sky-300">MI-COURSE</p><p className="whitespace-nowrap text-zinc-500">804,672 m</p></div>
              <div className="text-right"><p className="font-bold tracking-wide text-orange-300">ARRIVÉE</p><p className="text-zinc-500">1 609,344 m</p></div>
            </div>
          </div>
          <p className="mt-3 text-center text-[11px] text-zinc-500">Les points orange sont positionnés selon le temps réel écoulé depuis le départ, rapporté au temps total du mile. Le repère du demi-mile est visuel : aucun temps intermédiaire n’est estimé.</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {shifts.length ? shifts.map(shift => <div key={shift.gear} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-orange-500/15 text-sm font-bold text-orange-300">{shift.gear}→{shift.gear + 1}</span>
              <div><p className="text-sm font-medium text-zinc-200">Passage de rapport</p><p className="text-xs text-zinc-500">{fmt(shift.speed_kmh, 1)} km/h · {fmt(shift.rpm, 0)} tr/min</p></div>
            </div>
            <p className="whitespace-nowrap font-mono text-lg font-semibold text-orange-300">{fmt(shift.time_s)} s</p>
          </div>) : <p className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-4 text-sm text-zinc-500">Aucun temps de passage enregistré pour ce run.</p>}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-zinc-950 p-4">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-amber-300"><Trophy className="h-4 w-4" /> Meilleur temps au mile</div>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-white">{fmt(Number(bestRun.final_time_s))}<span className="ml-2 text-base font-medium text-zinc-400">s</span></p>
            <p className="mt-1 text-xs text-zinc-500">Temps réel enregistré dans le jeu</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-400"><Gauge className="h-4 w-4" /> Vitesse à l’arrivée</div>
            <p className="mt-2 font-mono text-2xl font-bold text-zinc-100">{bestRun.vmax_kmh == null ? '—' : fmt(bestRun.vmax_kmh, 1)}<span className="ml-2 text-sm font-medium text-zinc-500">km/h</span></p>
            <p className="mt-1 text-xs text-zinc-500">Régime : {bestRun.arrival_rpm == null ? '—' : `${fmt(bestRun.arrival_rpm, 0)} tr/min`}</p>
          </div>
        </div>
      </>}
    </section>
  </div>;
}

