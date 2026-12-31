import { useEffect, useMemo, useState } from 'react';
import { supabase, type Car } from '../lib/supabase';
import { Calculator, Info, RotateCcw, Save } from 'lucide-react';

const panel = 'bg-zinc-900 border border-zinc-800 rounded-xl p-5';
const field = 'w-full min-w-20 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
const fmt = (value: number | null, digits = 3) => value === null || !Number.isFinite(value)
  ? '—'
  : value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const read = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

type GearRow = { gear: number; rb: number; rf: number; dt: number; rpmAfter: number | null; vmax: number };

interface Props { car: Car | null; suggestedVmax: number | null; onCarUpdated: (car: Car) => void }

export default function DemultiplicationCalculator({ car, suggestedVmax, onCarUpdated }: Props) {
  const [gearCount, setGearCount] = useState(4);
  const [optimalMinRpm, setOptimalMinRpm] = useState('');
  const [optimalMaxRpm, setOptimalMaxRpm] = useState('');
  const [revLimiter, setRevLimiter] = useState('');
  const [speedAtFiveFive, setSpeedAtFiveFive] = useState('');
  const [targetVmax, setTargetVmax] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  // Recharge les données de la voiture à chaque changement de sélection.
  useEffect(() => {
    setGearCount(car?.gears_count ?? 4);
    setSpeedAtFiveFive(car?.reference_speed_1st_kmh != null ? String(car.reference_speed_1st_kmh) : '');
    setOptimalMinRpm(car?.optimal_min_rpm != null ? String(car.optimal_min_rpm) : '');
    setOptimalMaxRpm(car?.optimal_max_rpm != null ? String(car.optimal_max_rpm) : '');
    setRevLimiter(car?.max_ecu_rpm != null ? String(car.max_ecu_rpm) : '');
    setTargetVmax(suggestedVmax != null ? String(suggestedVmax) : '');
  }, [car?.id, car?.gears_count, car?.reference_speed_1st_kmh, car?.optimal_min_rpm, car?.optimal_max_rpm, car?.max_ecu_rpm, suggestedVmax]);

  const calculation = useMemo(() => {
    const optimalMin = read(optimalMinRpm);
    const optimalMax = read(optimalMaxRpm);
    const referenceSpeed = read(speedAtFiveFive);
    const finalSpeed = read(targetVmax);
    if (!referenceSpeed || !finalSpeed) return { rows: [] as GearRow[], error: null as string | null, rf: null as number | null };

    // En 1ʳᵉ avec RB = 5 et RF = 5, la démultiplication totale vaut 25. Cette mesure calibre la vitesse du jeu.
    const finalDt = 25 * referenceSpeed / finalSpeed;
    // Keep the first and last gear ratios within the game's limits.
    const minRf = Math.max(1, finalDt / 5);
    const maxRf = Math.min(5, finalDt / 0.4);
    if (minRf > maxRf) {
      return { rows: [] as GearRow[], error: 'Cette Vmax ne permet pas de construire une boîte avec les limites RF 1–5 et RB 0,4–5.', rf: null as number | null };
    }

    // Aim to shift from the top of the optimal band back to its bottom.
    const desiredDrop = optimalMin && optimalMax && optimalMin < optimalMax ? optimalMin / optimalMax : null;
    const desiredRf = desiredDrop === null ? null : finalDt / (5 * Math.pow(desiredDrop, gearCount - 1));
    const rf = desiredRf === null ? maxRf : Math.min(maxRf, Math.max(minRf, desiredRf));
    const lastRb = finalDt / rf;
    const stepRatio = Math.pow(lastRb / 5, 1 / (gearCount - 1));

    const rows: GearRow[] = Array.from({ length: gearCount }, (_, index) => {
      const rb = 5 * Math.pow(lastRb / 5, index / (gearCount - 1));
      const dt = rb * rf;
      const previousDt = index === 0 ? null : 5 * rf * Math.pow(stepRatio, index - 1);
      return {
        gear: index + 1,
        rb,
        rf,
        dt,
        rpmAfter: index === 0 || !optimalMax || previousDt === null ? null : optimalMax * dt / previousDt,
        vmax: referenceSpeed * 25 / dt,
      };
    });
    return { rows, error: null as string | null, rf };
  }, [gearCount, optimalMinRpm, optimalMaxRpm, speedAtFiveFive, targetVmax]);

  async function saveGearbox() {
    if (!car || !ready || calculation.rf == null) return;
    setSaving(true);
    setSaveNotice('');
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Ta session a expiré. Reconnecte-toi avant d’enregistrer.');
      const ratios = Array.from({ length: 9 }, (_, i) => calculation.rows[i]?.rb ?? null);
      const { data, error } = await supabase.from('cars').update({
        gears_count: gearCount,
        final_drive: calculation.rf,
        ratios,
        optimal_min_rpm: read(optimalMinRpm),
        optimal_max_rpm: read(optimalMaxRpm),
        max_ecu_rpm: limiter,
        reference_speed_1st_kmh: read(speedAtFiveFive),
        updated_at: new Date().toISOString()
      }).eq('id', car.id).eq('user_id', user.id).select('*').single();
      if (error) throw error;
      if (!data) throw new Error('Supabase n’a retourné aucune fiche voiture mise à jour.');
      onCarUpdated(data as Car);
      setSaveNotice('Boîte enregistrée sur la fiche voiture. Les prochains runs conserveront ces rapports.');
    } catch (error) {
      setSaveNotice(error instanceof Error ? error.message : 'Impossible d’enregistrer cette boîte.');
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setGearCount(car?.gears_count ?? 4);
    setOptimalMinRpm(car?.optimal_min_rpm != null ? String(car.optimal_min_rpm) : '');
    setOptimalMaxRpm(car?.optimal_max_rpm != null ? String(car.optimal_max_rpm) : '');
    setRevLimiter(car?.max_ecu_rpm != null ? String(car.max_ecu_rpm) : '');
    setSpeedAtFiveFive(car?.reference_speed_1st_kmh != null ? String(car.reference_speed_1st_kmh) : '');
    setTargetVmax(suggestedVmax != null ? String(suggestedVmax) : '');
  }

  const limiter = read(revLimiter);
  const ready = calculation.rows.length > 0;

  return <div className="space-y-6">
    <section className={panel + ' space-y-4'}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-orange-500 grid place-items-center"><Calculator className="w-5 h-5 text-zinc-950"/></div>
        <div><h2 className="text-lg font-semibold">Calculateur de démultiplication</h2><p className="text-xs text-zinc-500">{car ? `Données chargées : ${car.name}` : 'Sélectionne une voiture pour charger ses données'}</p></div>
        <button type="button" onClick={reset} className="ml-auto flex items-center gap-2 text-xs text-zinc-400 hover:text-white"><RotateCcw className="w-4 h-4"/> Réinitialiser</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <label className="block text-sm text-zinc-400">Nombre de rapports
          <select value={gearCount} onChange={e => setGearCount(Number(e.target.value))} className={field}>
            {Array.from({ length: 6 }, (_, i) => i + 4).map(n => <option key={n} value={n}>{n} rapports</option>)}
          </select>
        </label>
        <label className="block text-sm text-zinc-400">Vitesse de référence en 1ʳᵉ au rupteur (km/h)
          <input type="text" inputMode="decimal" value={speedAtFiveFive} onChange={e => setSpeedAtFiveFive(e.target.value)} className={field} placeholder="Ex. : 35"/>
        </label>
        <label className="block text-sm text-zinc-400 sm:col-span-2">Vmax souhaitée sur le dernier rapport (km/h)
          <input type="text" inputMode="decimal" value={targetVmax} onChange={e => setTargetVmax(e.target.value)} className={field} placeholder="Ex. : 300"/>
        </label>
        <div className="grid grid-cols-2 gap-3 sm:col-span-2">
          <label className="block text-sm text-zinc-400">Début de la plage optimale (tr/min)
            <input type="text" inputMode="decimal" value={optimalMinRpm} onChange={e => setOptimalMinRpm(e.target.value)} className={field} placeholder="Ex. : 5100"/>
          </label>
          <label className="block text-sm text-zinc-400">Fin de la plage optimale (tr/min)
            <input type="text" inputMode="decimal" value={optimalMaxRpm} onChange={e => setOptimalMaxRpm(e.target.value)} className={field} placeholder="Ex. : 6600"/>
          </label>
        </div>
        <label className="block text-sm text-zinc-400">Rupteur (tr/min)
          <input type="text" inputMode="decimal" value={revLimiter} onChange={e => setRevLimiter(e.target.value)} className={field} placeholder="Ex. : 7000"/>
        </label>
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400 space-y-1">
        <p><strong className="text-zinc-200">Limites du jeu :</strong> RF de 1,000 à 5,000 · RB de 0,400 à 5,000.</p>
        <p>La 1ʳᵉ est fixée à RB 5,000. Le calculateur cherche à passer du haut vers le bas de la plage optimale à chaque changement de rapport.</p>
        <p>Si la plage ne peut pas être respectée exactement avec la Vmax et les limites RB/RF, les rapports sont répartis au mieux et le régime réellement obtenu est affiché.</p>
      </div>
    </section>

    <section className={panel + ' space-y-4'}>
      <h3 className="font-semibold">Boîte proposée — résultats</h3>
      {calculation.error && <p className="rounded-lg border border-red-900 bg-red-950/30 p-3 text-sm text-red-300">{calculation.error}</p>}
      {!ready && !calculation.error && <p className="text-sm text-zinc-500">Renseigne la vitesse de référence en 1ʳᵉ au rupteur et la Vmax souhaitée sur le dernier rapport pour calculer la boîte.</p>}
      {ready && <>
        <p className="text-xs text-zinc-400">RF proposé : <strong className="text-sky-300">{fmt(calculation.rf, 3)}</strong> · 1ʳᵉ fixée à RB 5,000</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
              <th className="py-3 pr-3">Rapport</th><th className="pr-3">RB — rapport de boîte</th><th className="pr-3">RF — rapport final</th><th className="pr-3">DT — démultiplication totale</th><th className="pr-3">RP — régime après passage</th><th>Vmax au rupteur</th>
            </tr></thead>
            <tbody>{calculation.rows.map((row, index) => <tr key={row.gear} className="border-b border-zinc-800/60">
              <td className="py-3 pr-3 font-medium text-orange-300">{row.gear}{row.gear === 1 ? 'ʳᵉ' : 'ᵉ'}</td>
              <td className="pr-3 py-3 font-mono text-sky-300">{fmt(row.rb)}</td>
              <td className="pr-3 py-3 font-mono text-sky-300">{fmt(row.rf)}</td>
              <td className="pr-3 py-3 font-mono">{fmt(row.dt)}</td>
              <td className="py-3 font-mono">{index === 0 ? <span className="text-zinc-500">Départ</span> : row.rpmAfter === null ? '—' : <span className={limiter !== null && row.rpmAfter > limiter ? 'text-red-400' : 'text-sky-300'}>{fmt(row.rpmAfter, 0)} tr/min{limiter !== null && row.rpmAfter > limiter ? ' · au-dessus du rupteur' : ''}</span>}</td>
              <td className="py-3 font-mono text-emerald-300">{fmt(row.vmax, 1)} km/h</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="mt-4 border-t border-zinc-800 pt-4 space-y-2">
          <button type="button" onClick={saveGearbox} disabled={saving || !car} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50">
            <Save className="w-4 h-4"/> {saving ? 'Enregistrement…' : 'Enregistrer cette boîte sur la fiche voiture'}
          </button>
          <p className="text-xs text-zinc-500">Remplace la transmission actuelle de cette voiture. Les anciens runs gardent leurs réglages ; les prochains runs enregistreront cette boîte.</p>
          {saveNotice && <p className="text-sm text-emerald-300" role="status">{saveNotice}</p>}
        </div>
      </>}
    </section>
    <div className="flex items-start gap-2 rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 text-xs text-sky-200">
      <Info className="w-4 h-4 shrink-0 mt-0.5"/>
      <p>Le calculateur utilise la plage optimale comme cible de régime après passage. Si les contraintes de Vmax, RF et RB empêchent de respecter exactement cette plage, il affiche le régime réellement obtenu. Cette proposition reste à valider dans le jeu.</p>
    </div>
  </div>;
}
