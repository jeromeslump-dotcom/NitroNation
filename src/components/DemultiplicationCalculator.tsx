import { useMemo, useState } from 'react';
import { Calculator, Info, RotateCcw } from 'lucide-react';

const panel = 'bg-zinc-900 border border-zinc-800 rounded-xl p-5';
const field = 'w-full min-w-24 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
const fmt = (value: number, digits = 3) => Number.isFinite(value)
  ? value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  : '—';

type GearValues = { rb: string; rf: string; dt: string; rp: string };
type GearRow = { gear: number; rb: number | null; rf: number | null; dt: number | null; rpmAfter: number | null; calculated: 'rb' | 'rf' | 'dt' | null };

const emptyGear = (): GearValues => ({ rb: '', rf: '', dt: '', rp: '' });
const read = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export default function DemultiplicationCalculator() {
  const [gearCount, setGearCount] = useState(4);
  const [gears, setGears] = useState<GearValues[]>(() => Array.from({ length: 4 }, emptyGear));
  const [shiftRpm, setShiftRpm] = useState('');

  const rows = useMemo(() => {
    const shift = read(shiftRpm);
    const calculated = gears.map((gear, index) => {
      let rb = read(gear.rb);
      let rf = read(gear.rf);
      let dt = read(gear.dt);
      let calculatedCell: GearRow['calculated'] = null;
      const filled = [rb, rf, dt].filter(value => value !== null).length;
      if (filled === 2) {
        if (rb !== null && rf !== null && dt === null) { dt = rb * rf; calculatedCell = 'dt'; }
        else if (rb !== null && dt !== null && rf === null) { rf = dt / rb; calculatedCell = 'rf'; }
        else if (rf !== null && dt !== null && rb === null) { rb = dt / rf; calculatedCell = 'rb'; }
      }
      return { gear: index + 1, rb, rf, dt, calculatedCell, rpmAfter: null as number | null };
    });
    if (shift) {
      for (let index = 1; index < calculated.length; index++) {
        const enteredRp = read(gears[index].rp);
        const current = calculated[index];
        const previous = calculated[index - 1];
        if (!enteredRp) continue;
        if (current.dt !== null && previous.dt === null) { previous.dt = current.dt * shift / enteredRp; previous.calculatedCell = 'dt'; }
        else if (current.dt === null && previous.dt !== null) { current.dt = previous.dt * enteredRp / shift; current.calculatedCell = 'dt'; }
      }
    }
    return calculated.map((row, index) => ({
      ...row,
      rpmAfter: index === 0 || !shift || row.dt === null || calculated[index - 1].dt === null
        ? null : shift * row.dt / (calculated[index - 1].dt as number),
    }));
  }, [gears, shiftRpm]);

  function changeGearCount(count: number) {
    setGearCount(count);
    setGears(current => Array.from({ length: count }, (_, index) => current[index] ?? emptyGear()));
  }

  function updateCell(index: number, key: keyof GearValues, value: string) {
    setGears(current => current.map((gear, row) => row === index ? { ...gear, [key]: value } : gear));
  }

  function reset() {
    setGearCount(4);
    setGears(Array.from({ length: 4 }, emptyGear));
    setShiftRpm('');
  }

  const hasAnyValue = gears.some(gear => gear.rb.trim() || gear.rf.trim() || gear.dt.trim() || gear.rp.trim()) || shiftRpm.trim();

  return <div className="space-y-6">
    <section className={panel + ' space-y-4'}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-orange-500 grid place-items-center"><Calculator className="w-5 h-5 text-zinc-950"/></div>
        <div><h2 className="text-lg font-semibold">Calculateur de démultiplication</h2><p className="text-xs text-zinc-500">RB · RF · DT · régime après passage — calculs libres</p></div>
        <button type="button" onClick={reset} className="ml-auto flex items-center gap-2 text-xs text-zinc-400 hover:text-white"><RotateCcw className="w-4 h-4"/> Réinitialiser</button>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="text-sm text-zinc-400">Nombre de rapports
          <select value={gearCount} onChange={e => changeGearCount(Number(e.target.value))} className={field}>
            {Array.from({ length: 6 }, (_, i) => i + 4).map(n => <option key={n} value={n}>{n} rapports</option>)}
          </select>
        </label>
        <label className="text-sm text-zinc-400">Régime avant passage (tr/min)
          <input type="text" inputMode="decimal" value={shiftRpm} onChange={e => setShiftRpm(e.target.value)} className={field}/>
        </label>
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400 space-y-1">
        <p><strong className="text-zinc-200">Fonctionnement :</strong> remplis les cases que tu veux, dans n'importe quel ordre. Dès que deux valeurs d'une même ligne sont connues, la troisième est calculée automatiquement.</p>
        <p>DT = RB × RF · RB = DT ÷ RF · RF = DT ÷ RB.</p>
        <p>Le RP peut être saisi directement sur chaque rapport à partir de la 2ᵉ. Si un DT voisin est connu, l'autre DT peut être retrouvé automatiquement. La première ligne correspond au départ.</p>
        <p>Tu peux aussi saisir directement un RP : avec le DT du rapport d'arrivée (ou celui du rapport quitté), le calcul retrouve l'autre DT. Une valeur saisie manuellement n'est jamais écrasée.</p>
      </div>
    </section>

    <section className={panel + ' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Tableau de démultiplication</h3><span className="text-xs text-zinc-500">Toutes les cases numériques sont vides au départ.</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
            <th className="py-3 pr-3">Rapport</th><th className="pr-3">RB — rapport de boîte</th><th className="pr-3">RF — rapport final</th><th className="pr-3">DT — démultiplication totale</th><th>RP — régime après passage</th>
          </tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row.gear} className="border-b border-zinc-800/60">
            <td className="py-3 pr-3 font-medium text-orange-300">{row.gear}{row.gear === 1 ? 'ʳᵉ' : 'ᵉ'}</td>
            {(['rb', 'rf', 'dt'] as const).map(key => {
              const raw = gears[index][key];
              const value = row[key];
              const isCalculated = row.calculated === key;
              return <td key={key} className="pr-3 py-2">
                <input aria-label={`Rapport ${row.gear} ${key.toUpperCase()}`} type="text" inputMode="decimal" value={raw || (isCalculated && value !== null ? String(Number(value.toFixed(6))) : '')} onChange={e => updateCell(index, key, e.target.value)} className={field + (isCalculated ? ' border-sky-700 text-sky-200' : '')} placeholder=""/>
              </td>;
            })}
            <td className="font-mono">{index === 0 ? <span className="text-zinc-500">Départ</span> : <input aria-label={'Rapport ' + row.gear + ' RP'} type="text" inputMode="decimal" value={gears[index].rp || (row.rpmAfter !== null ? String(Math.round(row.rpmAfter)) : '')} onChange={e => updateCell(index, 'rp', e.target.value)} className={field + (!gears[index].rp && row.rpmAfter !== null ? ' border-sky-700 text-sky-200' : '')} placeholder=""/>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 text-xs text-sky-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5"/>
        <p>Une case bleue est une valeur calculée automatiquement. Le RP est modifiable. Si tu saisis 5 000 tr/min avec le régime de passage à 6 200 et le DT du rapport d'arrivée connu, le calcul peut retrouver le DT du rapport précédent (ou inversement).</p>
      </div>
      {!hasAnyValue && <p className="text-xs text-zinc-500">Aucune valeur préremplie : commence par n'importe quelle case du tableau.</p>}
    </section>
  </div>;
}
