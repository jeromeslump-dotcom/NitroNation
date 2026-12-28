import { useState } from 'react';
import { supabase, type Car, type Run, type ShiftPoint } from '../lib/supabase';
import {
  analyzeRun,
  adviseGearing,
  analyzeShiftRpms,
  circumferenceFromDiameterIn,
  gearPairLabel,
  rpmForSpeed,
} from '../lib/gears';
import { Plus, Trash2, CircleAlert, Timer, Gauge, TrendingUp, Lightbulb, Wand2, ArrowDownWideNarrow } from 'lucide-react';

interface Props {
  car: Car | null;
  runs: Run[];
  onRunsChanged: () => void;
  onCarUpdated: (car: Car) => void;
}

export default function RunAnalyzer({ car, runs, onRunsChanged, onCarUpdated }: Props) {
  const [label, setLabel] = useState('');
  const [shifts, setShifts] = useState<ShiftPoint[]>([]);
  const [finalTime, setFinalTime] = useState('');
  const [vmax, setVmax] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addShift() {
    setShifts([
      ...shifts,
      {
        gear: shifts.length + 1,
        time_s: '' as unknown as number,
        speed_kmh: '' as unknown as number,
        rpm: '' as unknown as number,
      },
    ]);
  }

  function updateShift(i: number, field: keyof ShiftPoint, value: string) {
    setShifts((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], [field]: value === '' ? ('' as unknown as number) : Number(value) };
      return next;
    });
  }

  async function saveRun() {
    if (!car) {
      setError("Choisissez ou créez d'abord une voiture dans l'onglet Réglages.");
      return;
    }
    const cleanShifts = shifts
      .filter((s) => s.time_s !== ('' as unknown as number) && s.speed_kmh !== ('' as unknown as number) && !Number.isNaN(s.time_s) && !Number.isNaN(s.speed_kmh))
      .map((s, i) => ({
        gear: i + 1,
        time_s: Number(s.time_s),
        speed_kmh: Number(s.speed_kmh),
        rpm: s.rpm != null && !Number.isNaN(s.rpm) && s.rpm !== 0 ? Number(s.rpm) : undefined,
      }));
    if (cleanShifts.length < 2) {
      setError('Ajoutez au moins deux passages de rapport.');
      return;
    }
    setSaving(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('runs')
      .insert({
        car_id: car.id,
        label: label.trim() || `Run ${new Date().toLocaleDateString('fr-FR')}`,
        shifts: cleanShifts,
        final_time_s: finalTime === '' ? null : Number(finalTime),
        vmax_kmh: vmax === '' ? null : Number(vmax),
      })
      .select()
      .single();
    if (err || !data) {
      setError('Erreur lors de la sauvegarde du run.');
      setSaving(false);
      return;
    }
    setShifts([]);
    setLabel('');
    setFinalTime('');
    setVmax('');
    setSaving(false);
    onRunsChanged();
  }

  async function deleteRun(id: string) {
    await supabase.from('runs').delete().eq('id', id);
    onRunsChanged();
  }

  async function applyAdvice(ratios: number[]) {
    if (!car) return;
    setSaving(true);
    const { data, error: err } = await supabase
      .from('cars')
      .update({ ratios })
      .eq('id', car.id)
      .select()
      .single();
    setSaving(false);
    if (!err && data) onCarUpdated(data as Car);
  }

  const carRuns = car ? runs.filter((r) => r.car_id === car.id) : [];
  const fd = car?.final_drive ?? 0;
  const tireCirc = circumferenceFromDiameterIn(car?.wheel_diameter_in ?? 0);

  return (
    <div className="space-y-6">
      <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-lg">Nouveau run{car ? ` — ${car.name}` : ''}</h2>
          <button
            onClick={addShift}
            className="text-sm text-orange-400 hover:text-orange-300 flex items-center gap-1"
          >
            <Plus className="w-4 h-4" /> Passage
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Nom du run</label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex: Réglage A"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Temps final 1 mile (s)</label>
            <input
              type="number"
              step="0.01"
              value={finalTime}
              onChange={(e) => setFinalTime(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Vitesse max (km/h)</label>
            <input
              type="number"
              step="0.1"
              value={vmax}
              onChange={(e) => setVmax(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm text-zinc-400 mb-2">
            Passages de rapports (temps en secondes et vitesse en km/h à chaque passage)
          </label>
          {shifts.length === 0 && (
            <p className="text-sm text-zinc-500">Ajoutez une ligne pour chaque passage de rapport.</p>
          )}
          <div className="space-y-2">
            {shifts.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-sm text-zinc-400 w-24 shrink-0">
                  {gearPairLabel(i + 1)}
                </span>
                <input
                  type="number"
                  step="0.01"
                  value={s.time_s}
                  onChange={(e) => updateShift(i, 'time_s', e.target.value)}
                  placeholder="Temps (s)"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <input
                  type="number"
                  step="0.1"
                  value={s.speed_kmh}
                  onChange={(e) => updateShift(i, 'speed_kmh', e.target.value)}
                  placeholder="km/h"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <input
                  type="number"
                  value={s.rpm ?? ''}
                  onChange={(e) => updateShift(i, 'rpm', e.target.value)}
                  placeholder="Régime réel (tr/min) — optionnel"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <button
                  onClick={() => setShifts(shifts.filter((_, j) => j !== i))}
                  className="p-2 text-zinc-500 hover:text-red-400"
                  aria-label="Supprimer le passage"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          onClick={saveRun}
          disabled={saving}
          className="bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 px-6 text-sm transition-colors"
        >
          {saving ? 'Sauvegarde…' : 'Enregistrer le run'}
        </button>
        {error && (
          <p className="text-sm text-red-400 flex items-center gap-1">
            <CircleAlert className="w-4 h-4" /> {error}
          </p>
        )}
      </section>

      {carRuns.length === 0 ? (
        <p className="text-zinc-500 text-sm">Aucun run enregistré pour cette voiture.</p>
      ) : (
        carRuns
          .slice()
          .reverse()
          .map((run) => {
            const advice =
              car && fd > 0 && tireCirc && car.ratios.length && car.rpm_at_vmax
                ? adviseGearing(run, {
                    ratios: car.ratios,
                    finalDrive: fd,
                    tireCirc,
                    redlineRpm: car.rpm_at_vmax,
                  })
                : null;
            const analysis = analyzeRun(run, {
              ratios: car?.ratios ?? [],
              finalDrive: fd > 0 ? fd : null,
            });
            const shiftChecks =
              car && fd > 0 && tireCirc && car.ratios.length && car.torque_curve.length && car.rpm_at_vmax
                ? analyzeShiftRpms(run, {
                    ratios: car.ratios,
                    finalDrive: fd,
                    tireCirc,
                    torqueCurve: car.torque_curve,
                    redlineRpm: car.rpm_at_vmax,
                  })
                : [];
            const lastSpeed = run.shifts.length
              ? Math.max(...run.shifts.map((s) => s.speed_kmh))
              : null;
            return (
              <section key={run.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="font-semibold text-lg">{run.label}</h3>
                  <button
                    onClick={() => deleteRun(run.id)}
                    className="p-2 text-zinc-500 hover:text-red-400"
                    aria-label="Supprimer le run"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-zinc-800/60 rounded-lg p-3">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                      <Timer className="w-3.5 h-3.5" /> Temps final
                    </div>
                    <p className="font-mono text-lg font-semibold">
                      {run.final_time_s != null ? `${run.final_time_s} s` : '—'}
                    </p>
                  </div>
                  <div className="bg-zinc-800/60 rounded-lg p-3">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                      <Gauge className="w-3.5 h-3.5" /> Vitesse max
                    </div>
                    <p className="font-mono text-lg font-semibold">
                      {run.vmax_kmh != null ? `${run.vmax_kmh} km/h` : '—'}
                    </p>
                  </div>
                  <div className="bg-zinc-800/60 rounded-lg p-3">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                      <TrendingUp className="w-3.5 h-3.5" /> Vitesse dernier rapport
                    </div>
                    <p className="font-mono text-lg font-semibold">
                      {lastSpeed != null ? `${lastSpeed} km/h` : '—'}
                    </p>
                  </div>
                  <div className="bg-zinc-800/60 rounded-lg p-3">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                      Temps de passage boîte
                    </div>
                    <p className="font-mono text-lg font-semibold">
                      {car?.shift_time_ms != null ? `${car.shift_time_ms} ms` : '—'}
                    </p>
                  </div>
                  <div className="bg-zinc-800/60 rounded-lg p-3">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
                      Régime estimé à la ligne (dernier rapport)
                    </div>
                    <p className="font-mono text-lg font-semibold">
                      {run.vmax_kmh != null && fd > 0 && car && car.ratios.length && tireCirc
                        ? `${rpmForSpeed(
                            run.vmax_kmh,
                            car.ratios[car.ratios.length - 1],
                            fd,
                            tireCirc
                          )} tr/min`
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-zinc-400 text-left border-b border-zinc-800">
                        <th className="py-2 pr-4 font-medium">Passage</th>
                        <th className="py-2 pr-4 font-medium">Temps (s)</th>
                        <th className="py-2 pr-4 font-medium">Vitesse (km/h)</th>
                        <th className="py-2 pr-4 font-medium">Écart temps</th>
                        <th className="py-2 font-medium">Régime (réel / estimé)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {run.shifts
                        .slice()
                        .sort((a, b) => a.time_s - b.time_s)
                        .map((s, i, arr) => {
                          const gap = i > 0 ? (s.time_s - arr[i - 1].time_s).toFixed(2) : '—';
                          const ratio = car?.ratios[s.gear - 1];
                          const estimated =
                            fd > 0 && ratio && !Number.isNaN(ratio) && tireCirc
                              ? rpmForSpeed(s.speed_kmh, ratio, fd, tireCirc)
                              : null;
                          const rpm = s.rpm ?? null;
                          const showEstimate = estimated !== null && (rpm === null || Math.abs(rpm - estimated) > estimated * 0.02);
                          return (
                            <tr key={i} className="border-b border-zinc-800/50">
                              <td className="py-2 pr-4 font-medium text-orange-400 whitespace-nowrap">
                                {gearPairLabel(s.gear)}
                              </td>
                              <td className="py-2 pr-4 font-mono">{s.time_s}</td>
                              <td className="py-2 pr-4 font-mono">{s.speed_kmh}</td>
                              <td className="py-2 pr-4 font-mono text-zinc-400">{gap}</td>
                              <td className="py-2 font-mono text-zinc-400">
                                {rpm !== null ? (
                                  <span>
                                    <span className="text-emerald-400 font-semibold">{rpm}</span>
                                    {showEstimate && <span> / {estimated} est.</span>}
                                  </span>
                                ) : estimated !== null ? (
                                  `${estimated} est.`
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                {shiftChecks.some((c) => c.status !== 'na') && (
                  <div className="bg-zinc-800/60 border border-zinc-700 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-zinc-300 font-medium">
                      <ArrowDownWideNarrow className="w-4 h-4" /> Régime après chaque passage
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-zinc-400 text-left border-b border-zinc-800">
                            <th className="py-2 pr-4 font-medium">Passage</th>
                            <th className="py-2 pr-4 font-medium">Régime après</th>
                            <th className="py-2 pr-4 font-medium">Zone puissance maxi</th>
                            <th className="py-2 font-medium">Rapport conseillé</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shiftChecks
                            .filter((c) => c.status !== 'na')
                            .map((c) => (
                              <tr key={c.fromGear} className="border-b border-zinc-800/50">
                                <td className="py-2 pr-4 font-medium text-orange-400 whitespace-nowrap">
                                  {gearPairLabel(c.fromGear)}
                                </td>
                                <td className="py-2 pr-4 font-mono">
                                  {c.rpmAfterReal != null ? (
                                    <span className="text-emerald-400 font-semibold">{c.rpmAfterReal}</span>
                                  ) : c.rpmAfterEst != null ? (
                                    `${c.rpmAfterEst} est.`
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2 pr-4 font-mono text-zinc-400">
                                  {c.peakRpm != null
                                    ? c.status === 'ok'
                                      ? `dans la zone (pic ${c.peakRpm})`
                                      : `trop bas (pic ${c.peakRpm})`
                                    : '—'}
                                </td>
                                <td className="py-2 font-mono">
                                  {c.suggestedRatio != null ? (
                                    <span className="text-amber-400 font-semibold">{c.suggestedRatio}</span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                    {shiftChecks.some((c) => c.suggestedRatio != null) && (
                      <button
                        onClick={() =>
                          applyAdvice(
                            car!.ratios.map((r, i) => {
                              const c = shiftChecks.find((chk) => chk.toGear === i + 1);
                              return c?.suggestedRatio != null ? c.suggestedRatio : r;
                            })
                          )
                        }
                        disabled={saving}
                        className="bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2 px-4 text-sm flex items-center gap-2 transition-colors"
                      >
                        <Wand2 className="w-4 h-4" /> Appliquer les rapports ajustés
                      </button>
                    )}
                  </div>
                )}

                {analysis && analysis.issues.length > 0 && (
                  <ul className="text-sm text-amber-400 space-y-1">
                    {analysis.issues.map((issue, i) => (
                      <li key={i} className="flex items-center gap-1.5">
                        <CircleAlert className="w-4 h-4 shrink-0" /> {issue}
                      </li>
                    ))}
                  </ul>
                )}

                {advice && (
                  <div className="bg-zinc-800/60 border border-orange-500/30 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-orange-400 font-medium">
                      <Lightbulb className="w-4 h-4" /> Amélioration proposée
                    </div>
                    {advice.timeOnLimiterS === 0 ? (
                      <p className="text-sm text-zinc-300">{advice.notes[0]}</p>
                    ) : (
                      <>
                        <p className="text-sm text-zinc-300">
                          Vous êtes au rupteur sur les <span className="font-semibold text-orange-400">{advice.timeOnLimiterS} s</span> finales,
                          le dernier rapport ne permet que {advice.speedAtRedlineKmh} km/h.
                          Allongez tous les rapports d'environ
                          <span className="font-semibold text-orange-400"> {((1 / advice.factor - 1) * 100).toFixed(1)} %</span>,
                          puis confirmez au prochain run.
                        </p>
                        {advice.notes.map((n, i) => (
                          <p key={i} className="text-xs text-amber-400">{n}</p>
                        ))}
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="text-zinc-400 text-left border-b border-zinc-800">
                                <th className="py-2 pr-4 font-medium">Rapport</th>
                                <th className="py-2 pr-4 font-medium">Actuel</th>
                                <th className="py-2 font-medium">Proposé</th>
                              </tr>
                            </thead>
                            <tbody>
                              {advice.proposedRatios.map((pr, i) => {
                                const current = car?.ratios[i];
                                const changed = current !== undefined && Math.abs(current - pr) > 0.0005;
                                return (
                                  <tr key={i} className="border-b border-zinc-800/50">
                                    <td className="py-2 pr-4 font-medium text-orange-400">{i + 1}</td>
                                    <td className="py-2 pr-4 font-mono">
                                      {current !== undefined && !Number.isNaN(current) ? current : '—'}
                                    </td>
                                    <td className={`py-2 font-mono ${changed ? 'text-emerald-400 font-semibold' : 'text-zinc-400'}`}>
                                      {pr}
                                      {changed && ' ←'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <button
                          onClick={() => applyAdvice(advice.proposedRatios)}
                          disabled={saving}
                          className="bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2 px-4 text-sm flex items-center gap-2 transition-colors"
                        >
                          <Wand2 className="w-4 h-4" /> Appliquer ces rapports à la boîte
                        </button>
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })
      )}
    </div>
  );
}
