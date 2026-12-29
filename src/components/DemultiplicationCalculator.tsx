import { useMemo, useState } from 'react';
import { Calculator, Info, RotateCcw } from 'lucide-react';

const panel = 'bg-zinc-900 border border-zinc-800 rounded-xl p-5';
const field = 'w-full min-w-20 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
const fmt = (value: number | null, digits = 3) => value === null || !Number.isFinite(value)
  ? '—'
  : value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type GearValues = { rb: string; rf: string; dt: string; rp: string; vmax: string };
type GearRow = { gear: number; rb: number | null; rf: number | null; dt: number | null; rpmAfter: number | null; calculated: Partial<Record<'rb' | 'rf' | 'dt', boolean>> };

const emptyGear = (): GearValues => ({ rb: '', rf: '', dt: '', rp: '', vmax: '' });
const read = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export default function DemultiplicationCalculator() {
  const [gearCount, setGearCount] = useState(4);
  const [gears, setGears] = useState<GearValues[]>(() => Array.from({ length: 4 }, emptyGear));
  const [shiftRpm, setShiftRpm] = useState('');
  const [revLimiter, setRevLimiter] = useState('');
  const [speedAtFiveFive, setSpeedAtFiveFive] = useState('');

  const rows = useMemo(() => {
    const shift = read(shiftRpm);
    const referenceSpeed = read(speedAtFiveFive);
    const result: GearRow[] = gears.map((gear, index) => ({
      gear: index + 1,
      rb: read(gear.rb),
      rf: read(gear.rf),
      dt: read(gear.dt),
      rpmAfter: null,
      calculated: {},
    }));

    // Repeat the two calculation rules so a value found from RP can also
    // complete RB/RF/DT on that row, and then feed the next calculation.
    for (let pass = 0; pass < gears.length * 4; pass++) {
      let changed = false;
      // RF is the final-drive ratio: it is common to every gear.
      // Take the first available RF (entered or calculated) and propagate it.
      // A manually entered Vmax is a target: convert it to DT using the 5/5 reference.
      if (referenceSpeed !== null) {
        result.forEach((row, index) => {
          const targetVmax = read(gears[index].vmax);
          if (targetVmax !== null) {
            row.dt = 25 * referenceSpeed / targetVmax;
            row.rb = null;
            row.calculated.dt = true;
            row.calculated.rb = true;
          }
        });
      }
      const sharedRf = result.find(row => row.rf !== null)?.rf ?? null;
      if (sharedRf !== null) {
        for (const row of result) {
          if (row.rf === null) {
            row.rf = sharedRf;
            row.calculated.rf = true;
            changed = true;
          }
        }
      }

      for (let i = 0; i < result.length; i++) {
        const row = result[i];
        const count = [row.rb, row.rf, row.dt].filter(v => v !== null).length;
        if (count === 2) {
          if (row.rb !== null && row.rf !== null && row.dt === null) {
            row.dt = row.rb * row.rf; row.calculated.dt = true; changed = true;
          } else if (row.rb !== null && row.dt !== null && row.rf === null) {
            row.rf = row.dt / row.rb; row.calculated.rf = true; changed = true;
          } else if (row.rf !== null && row.dt !== null && row.rb === null) {
            row.rb = row.dt / row.rf; row.calculated.rb = true; changed = true;
          }
        }
      }
      if (shift) {
        for (let i = 1; i < result.length; i++) {
          const enteredRp = read(gears[i].rp);
          if (!enteredRp) continue;
          const current = result[i];
          const previous = result[i - 1];
          if (current.dt !== null && previous.dt === null) {
            previous.dt = current.dt * shift / enteredRp;
            previous.calculated.dt = true;
            changed = true;
          } else if (current.dt === null && previous.dt !== null) {
            current.dt = previous.dt * enteredRp / shift;
            current.calculated.dt = true;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    return result.map((row, i) => ({
      ...row,
      rpmAfter: i === 0 || !shift || row.dt === null || result[i - 1].dt === null
        ? null : shift * row.dt / (result[i - 1].dt as number),
    }));
  }, [gears, shiftRpm, speedAtFiveFive]);

  function changeGearCount(count: number) {
    setGearCount(count);
    setGears(current => Array.from({ length: count }, (_, index) => current[index] ?? emptyGear()));
  }

  function updateCell(index: number, key: keyof GearValues, value: string) {
    if (key === 'rp') {
      const limit = read(revLimiter);
      const entered = read(value);
      if (limit !== null && entered !== null) value = String(Math.min(entered, limit));
    }
    setGears(current => current.map((gear, row) => row === index ? { ...gear, [key]: value } : gear));
  }

  function updateSlider(index: number, key: 'rb' | 'rf' | 'dt' | 'rp', value: string) {
    if (key === 'rp') {
      const limit = read(revLimiter);
      const targetRp = limit === null ? Number(value) : Math.min(Number(value), limit);
      const previousDt = rows[index - 1]?.dt;
      const shift = read(shiftRpm);
      setGears(current => current.map((gear, row) => {
        if (row !== index) return gear;
        const next = { ...gear, rp: String(targetRp) };
        if (previousDt !== null && previousDt !== undefined && shift !== null) {
          next.dt = String(previousDt * targetRp / shift);
          next.rb = '';
        }
        return next;
      }));
      return;
    }
    setGears(current => {
      if (key === 'rf') {
        // RF is shared by every gear and restricted to the 1.000–5.000 range.
        const boundedRf = String(Math.min(5, Math.max(1, Number(value))));
        return current.map(gear => ({ ...gear, rf: boundedRf, rb: '' }));
      }
      return current.map((gear, row) => {
        if (row !== index) return gear;
        if (key === 'rb') return { ...gear, rb: value, dt: '' };
        if (key === 'dt') return { ...gear, dt: value, rb: '' };
        return gear;
      });
    });
  }

  function resultControl(index: number, key: 'rb' | 'rf' | 'dt' | 'rp', value: number | null) {
    if (value === null) return <span className="text-zinc-500">—</span>;
    const isRpm = key === 'rp';
    const min = isRpm ? Math.max(1, value - 1000) : key === 'rf' ? 1 : Math.max(0.001, value * 0.8);
    const limiter = read(revLimiter);
    const max = isRpm ? (limiter ?? value + 1000) : key === 'rf' ? 5 : value * 1.2;
    const step = isRpm ? 10 : 0.001;
    return <div className="flex min-w-[145px] flex-col gap-1">
      <span>{fmt(value, isRpm ? 0 : 3)}</span>
      <input
        aria-label={`Ajuster ${key.toUpperCase()} du rapport ${index + 1}`}
        type="range"
        min={min}
        max={Math.max(min + step, max)}
        step={step}
        value={value}
        onChange={event => updateSlider(index, key, event.target.value)}
        className="w-28 cursor-pointer accent-orange-500"
        title={`Ajuster ${key.toUpperCase()}`}
      />
    </div>;
  }

  function reset() {
    setGearCount(4);
    setGears(Array.from({ length: 4 }, emptyGear));
    setShiftRpm('');
    setRevLimiter('');
    setSpeedAtFiveFive('');
  }

  const hasAnyValue = gears.some(gear => gear.rb.trim() || gear.rf.trim() || gear.dt.trim() || gear.rp.trim()) || shiftRpm.trim() || revLimiter.trim() || speedAtFiveFive.trim();

  return <div className="space-y-6">
    <section className={panel + ' space-y-4'}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-orange-500 grid place-items-center"><Calculator className="w-5 h-5 text-zinc-950"/></div>
        <div><h2 className="text-lg font-semibold">Calculateur de démultiplication</h2><p className="text-xs text-zinc-500">RB · RF · DT · régime après passage — calculs libres</p></div>
        <button type="button" onClick={reset} className="ml-auto flex items-center gap-2 text-xs text-zinc-400 hover:text-white"><RotateCcw className="w-4 h-4"/> Réinitialiser</button>
      </div>
      <label className="block max-w-xs text-sm text-zinc-400">Nombre de rapports
        <select value={gearCount} onChange={e => changeGearCount(Number(e.target.value))} className={field}>
          {Array.from({ length: 6 }, (_, i) => i + 4).map(n => <option key={n} value={n}>{n} rapports</option>)}
        </select>
      </label>
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400 space-y-1">
        <p><strong className="text-zinc-200">Calculs :</strong> DT = RB × RF · RB = DT ÷ RF · RF = DT ÷ RB.</p>
        <p>RP = régime avant passage × DT du rapport d'arrivée ÷ DT du rapport précédent.</p>
        <p>Les valeurs calculées se propagent automatiquement. Une Vmax saisie avec la vitesse de référence 5/5 permet de calculer DT, puis RB avec RF.</p>
      </div>
    </section>

    <section className={panel + ' space-y-4'}>
      <h3 className="font-semibold">Tableau de démultiplication — résultats</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-sm">
          <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
            <th className="py-3 pr-3">Rapport</th><th className="pr-3">RB — rapport de boîte</th><th className="pr-3">RF — rapport final</th><th className="pr-3">DT — démultiplication totale</th><th className="pr-3">RP — régime après passage</th><th>Vmax au rupteur</th>
          </tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row.gear} className="border-b border-zinc-800/60">
            <td className="py-3 pr-3 font-medium text-orange-300">{row.gear}{row.gear === 1 ? 'ʳᵉ' : 'ᵉ'}</td>
            {(['rb', 'rf', 'dt'] as const).map(key => <td key={key} className={'pr-3 py-3 font-mono ' + (row.calculated[key] ? 'text-sky-300' : 'text-zinc-200')}>{resultControl(index, key, row[key])}</td>)}
            <td className="py-3 font-mono text-sky-300">{index === 0 ? <span className="text-zinc-500">Départ</span> : row.rpmAfter === null ? <span className="text-zinc-500">—</span> : <div className="flex min-w-[145px] flex-col gap-1"><span>{fmt(row.rpmAfter, 0)} tr/min</span><input aria-label={`Ajuster RP du rapport ${index + 1}`} type="range" min={Math.max(1, row.rpmAfter - 1000)} max={row.rpmAfter + 1000} step={10} value={row.rpmAfter} onChange={event => updateSlider(index, 'rp', event.target.value)} className="w-28 cursor-pointer accent-orange-500" /></div>}</td><td className="py-3 font-mono text-emerald-300">{row.dt !== null && read(speedAtFiveFive) !== null ? <>{fmt((read(speedAtFiveFive) as number) * 25 / row.dt, 1)} km/h</> : <span className="text-zinc-500">—</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!hasAnyValue && <p className="text-xs text-zinc-500">Les résultats apparaîtront ici dès que tu auras saisi des valeurs dans le formulaire ci-dessous.</p>}
    </section>

    <section className={panel + ' space-y-4'}>
      <h3 className="font-semibold">Champs à remplir</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <label className="block text-sm text-zinc-400">Régime avant passage (tr/min)
          <input type="text" inputMode="decimal" value={shiftRpm} onChange={e => setShiftRpm(e.target.value)} className={field} placeholder="Ex. : 6200"/>
        </label>
        <label className="block text-sm text-zinc-400">Rupteur (tr/min)
          <input type="text" inputMode="decimal" value={revLimiter} onChange={e => setRevLimiter(e.target.value)} className={field} placeholder="Ex. : 7000"/>
        </label>
        <label className="block text-sm text-zinc-400">Vitesse en 5/5 au rupteur (km/h)
          <input type="text" inputMode="decimal" value={speedAtFiveFive} onChange={e => setSpeedAtFiveFive(e.target.value)} className={field} placeholder="Ex. : 46"/>
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-sm">
          <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
            <th className="py-3 pr-3">Rapport</th><th className="pr-3">RB</th><th className="pr-3">RF</th><th className="pr-3">DT</th><th className="pr-3">RP (tr/min)</th><th>Vmax (km/h)</th>
          </tr></thead>
          <tbody>{gears.map((gear, index) => <tr key={index} className="border-b border-zinc-800/60">
            <td className="py-2 pr-3 font-medium text-orange-300">{index + 1}{index === 0 ? 'ʳᵉ' : 'ᵉ'}</td>
            {(['rb', 'rf', 'dt'] as const).map(key => <td key={key} className="pr-3 py-2">
              <input aria-label={'Rapport ' + (index + 1) + ' ' + key.toUpperCase()} type="text" inputMode="decimal" value={gear[key]} onChange={e => updateCell(index, key, e.target.value)} onBlur={e => { if (key === 'rf' && read(e.target.value) !== null) updateCell(index, 'rf', String(Math.min(5, Math.max(1, read(e.target.value) as number)))); }} className={field} placeholder=""/>
            </td>)}
            <td className="py-2 pr-3">{index === 0 ? <span className="text-xs text-zinc-500">Départ</span> : <input aria-label={'Rapport ' + (index + 1) + ' RP'} type="text" inputMode="decimal" value={gear.rp} onChange={e => updateCell(index, 'rp', e.target.value)} className={field} placeholder=""/>}</td><td className="py-2"><input aria-label={'Rapport ' + (index + 1) + ' Vmax'} type="text" inputMode="decimal" value={gear.vmax} onChange={e => updateCell(index, 'vmax', e.target.value)} className={field} placeholder=""/></td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 text-xs text-sky-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5"/>
        <p>Tu peux saisir les valeurs dans n'importe quel ordre. Dès que deux cases parmi RB, RF et DT sont renseignées sur une ligne, la troisième est calculée. Tu peux aussi saisir une Vmax cible par rapport : avec la vitesse de référence 5/5, le calcul retrouve DT puis RB. Pour le RP, indique le régime après passage : avec le régime avant passage et un DT connu, le calcul retrouve le DT voisin.</p>
      </div>
    </section>
  </div>;
}
