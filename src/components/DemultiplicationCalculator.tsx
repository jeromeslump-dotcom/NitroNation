import { useMemo, useState } from 'react';
import { Calculator, Info, RotateCcw } from 'lucide-react';

const panel = 'bg-zinc-900 border border-zinc-800 rounded-xl p-5';
const field = 'w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
const fmt = (value: number, digits = 3) => Number.isFinite(value)
  ? value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  : '—';

type GearRow = {
  gear: number;
  total: number;
  ratio: number;
  rpmAfter: number | null;
};

export default function DemultiplicationCalculator() {
  const [gearCount, setGearCount] = useState(4);
  const [finalDrive, setFinalDrive] = useState('');
  const [launchTotal, setLaunchTotal] = useState('');
  const [lastTotal, setLastTotal] = useState('');
  const [shiftRpm, setShiftRpm] = useState('');
  const [targetRpm, setTargetRpm] = useState('');

  const result = useMemo(() => {
    const values = [finalDrive, launchTotal, lastTotal, shiftRpm, targetRpm];
    if (values.every(value => value.trim() === '')) return { rows: [] as GearRow[], error: null as string | null };
    if (values.some(value => value.trim() === '')) return { rows: [] as GearRow[], error: 'Renseigne les 5 paramètres pour lancer le calcul.' };
    const rf = Number(finalDrive);
    const first = Number(launchTotal);
    const last = Number(lastTotal);
    const shift = Number(shiftRpm);
    const target = Number(targetRpm);
    const valid = [rf, first, last, shift, target].every(Number.isFinite)
      && rf > 0 && first > 0 && last > 0 && shift > 0 && target > 0;
    if (!valid) return { rows: [] as GearRow[], error: 'Toutes les valeurs doivent être des nombres positifs.' };
    if (target >= shift) return { rows: [] as GearRow[], error: 'Le régime cible doit être inférieur au régime avant passage.' };

    const step = shift / target;
    const totals = Array.from({ length: gearCount }, (_, index) =>
      index === 0 ? first : last * Math.pow(step, gearCount - 1 - index)
    );
    const rows = totals.map((total, index): GearRow => ({
      gear: index + 1,
      total,
      ratio: total / rf,
      rpmAfter: index === 0 ? null : shift * total / totals[index - 1],
    }));
    return { rows, error: null as string | null };
  }, [gearCount, finalDrive, launchTotal, lastTotal, shiftRpm, targetRpm]);

  const rf = Number(finalDrive);
  const maxTotal = 3;
  const last = result.rows[result.rows.length - 1];
  const overLimit = !!last && last.total > maxTotal + 1e-9;

  function reset() {
    setGearCount(4);
    setFinalDrive('');
    setLaunchTotal('');
    setLastTotal('');
    setShiftRpm('');
    setTargetRpm('');
  }

  return <div className="space-y-6">
    <section className={panel + ' space-y-4'}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-orange-500 grid place-items-center"><Calculator className="w-5 h-5 text-zinc-950"/></div>
        <div><h2 className="text-lg font-semibold">Calculateur de démultiplication</h2><p className="text-xs text-zinc-500">RB · RF · DT · régime après passage — calculs liés automatiquement</p></div>
        <button type="button" onClick={reset} className="ml-auto flex items-center gap-2 text-xs text-zinc-400 hover:text-white"><RotateCcw className="w-4 h-4"/> Réinitialiser</button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <label className="text-sm text-zinc-400">Nombre de rapports
          <select value={gearCount} onChange={e => setGearCount(Number(e.target.value))} className={field}>
            {Array.from({ length: 6 }, (_, i) => i + 4).map(n => <option key={n} value={n}>{n} rapports</option>)}
          </select>
        </label>
        <label className="text-sm text-zinc-400">RF — rapport final
          <input type="number" min="0.001" step="0.001" value={finalDrive} onChange={e => setFinalDrive(e.target.value)} className={field}/>
        </label>
        <label className="text-sm text-zinc-400">DT de 1ʳᵉ — départ
          <input type="number" min="0.001" step="0.001" value={launchTotal} onChange={e => setLaunchTotal(e.target.value)} className={field}/>
        </label>
        <label className="text-sm text-zinc-400">DT du dernier rapport (maximum 3)
          <input type="number" min="1" max="3" step="0.001" value={lastTotal} onChange={e => setLastTotal(e.target.value)} className={field}/>
        </label>
        <label className="text-sm text-zinc-400">Régime avant passage (tr/min)
          <input type="number" min="1" step="10" value={shiftRpm} onChange={e => setShiftRpm(e.target.value)} className={field}/>
        </label>
        <label className="text-sm text-zinc-400">Régime cible après passage (tr/min)
          <input type="number" min="1" step="10" value={targetRpm} onChange={e => setTargetRpm(e.target.value)} className={field}/>
        </label>
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400 space-y-1">
        <p><strong className="text-zinc-200">Principe :</strong> aucun réglage n'est prérempli. Saisis les cinq paramètres pour afficher le tableau calculé.</p>
        <p>DT = RB × RF · RB = DT ÷ RF · régime après passage = régime avant × DT du rapport d'arrivée ÷ DT du rapport quitté.</p>
      </div>
      {result.error && <p className="text-sm text-red-300">{result.error}</p>}
      {overLimit && <p className="text-sm text-amber-300">La démultiplication du dernier rapport dépasse 3. Réduis sa valeur pour respecter la limite.</p>}
    </section>

    <section className={panel + ' space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Résultats calculés</h3><span className="text-xs text-zinc-500">Les cellules calculées apparaissent dès que les paramètres sont complets.</span></div>
      {result.rows.length === 0 ? <p className="text-sm text-zinc-500">Le tableau restera vide tant que les paramètres ne sont pas renseignés.</p> : <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead><tr className="text-left text-zinc-500 border-b border-zinc-800">
            <th className="py-3 pr-3">Rapport</th><th className="pr-3">RB — rapport de boîte</th><th className="pr-3">RF</th><th className="pr-3">DT — démultiplication totale</th><th>RP — régime après passage</th>
          </tr></thead>
          <tbody>{result.rows.map(row => <tr key={row.gear} className="border-b border-zinc-800/60">
            <td className="py-3 pr-3 font-medium text-orange-300">{row.gear}{row.gear === 1 ? 'ʳᵉ' : row.gear === 2 ? 'ᵉ' : 'ᵉ'}</td>
            <td className="pr-3 font-mono">{fmt(row.ratio)}</td><td className="pr-3 font-mono">{fmt(rf)}</td>
            <td className="pr-3 font-mono">{fmt(row.total)}</td>
            <td className="font-mono">{row.rpmAfter === null ? <span className="text-zinc-500">Départ</span> : <>{fmt(row.rpmAfter, 0)} tr/min</>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {result.rows.length > 0 && <div className="flex items-start gap-2 rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 text-xs text-sky-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5"/>
        <p>Le régime affiché sur chaque ligne est celui obtenu en entrant dans ce rapport. La 1ʳᵉ correspond au départ ; la 2ᵉ et les suivantes affichent le régime après le passage depuis le rapport précédent. Les valeurs sont calculées sans arrondir les nombres intermédiaires.</p>
      </div>}
    </section>
  </div>;
}
