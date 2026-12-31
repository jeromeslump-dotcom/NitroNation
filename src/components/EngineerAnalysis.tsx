import { useState } from 'react';
import { supabase, type Car, type Run } from '../lib/supabase';
import { optimizeCarSetup } from '../lib/optimizer';
import { Activity, Save } from 'lucide-react';

interface Props { car: Car | null; runs: Run[]; onCarUpdated: (car: Car) => void }
const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const fmt = (value: number | null | undefined, digits = 3) =>
  value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(digits).replace('.', ',');

export default function EngineerAnalysis({ car, runs, onCarUpdated }: Props) {
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  async function saveProposal(proposal: ReturnType<typeof optimizeCarSetup>) {
    if (!car) return;
    setSaving(true);
    setNotice('');
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Ta session a expiré. Reconnecte-toi avant d’enregistrer.');
      const ratios = Array.from({ length: 9 }, (_, i) => i < proposal.gears.length ? proposal.gears[i] : null);
      const { data, error } = await supabase.from('cars').update({
        gears_count: proposal.gears.length,
        final_drive: proposal.finalDrive,
        ratios,
        updated_at: new Date().toISOString()
      }).eq('id', car.id).eq('user_id', user.id).select('*').single();
      if (error) throw error;
      if (!data) throw new Error('Supabase n’a retourné aucune fiche voiture mise à jour.');
      onCarUpdated(data as Car);
      setNotice('Boîte proposée enregistrée sur la fiche voiture. Tu peux maintenant saisir un nouveau run avec ces rapports.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Impossible d’enregistrer la boîte proposée.');
    } finally {
      setSaving(false);
    }
  }
  if (!car) return <section className={panel}><h2 className="font-semibold text-lg">Analyse de l’ingénieur</h2><p className="text-sm text-zinc-400 mt-2">Sélectionne une voiture pour lancer l’analyse.</p></section>;
  try {
    const proposal = optimizeCarSetup(car, runs);
    return <div className="space-y-6"><section className={panel}>
      <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-400"/><div><h2 className="font-semibold text-lg">Analyse de l’ingénieur — {car.name}</h2><p className="text-xs text-zinc-500">Étagement théorique fondé sur la plage de régime optimale et un run réel.</p></div></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm mt-5">
        <Value label="Rapport final (RF) conservé" value={fmt(proposal.finalDrive)}/>
        <Value label="Run de référence" value={proposal.referenceRun}/>
        <Value label="Temps réel de référence" value={`${fmt(proposal.referenceTime)} s`}/>
        <Value label="Régime de passage proposé" value={`${fmt(Number(car.optimal_max_rpm),0)} tr/min`}/>
        <Value label="Régime après passage visé" value={`${fmt(Number(car.optimal_min_rpm),0)} tr/min`}/>
        <Value label="Lancement du run de référence" value={proposal.launchRpm == null ? '—' : `${fmt(proposal.launchRpm,0)} tr/min`}/>
      </div>
      <div className="mt-4"><p className="text-xs text-zinc-500 mb-2">Étagement proposé — premier rapport conservé, suivants recalculés</p><div className="flex flex-wrap gap-2">{proposal.gears.map((ratio, i) => <span key={i} className="rounded-lg bg-zinc-800 px-3 py-2 text-sm"><span className="text-zinc-500">{i+1}{i===0?'re':'e'}</span> <b className="font-mono">{fmt(ratio)}</b></span>)}</div></div>
      <div className="overflow-x-auto mt-4"><table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Régime avant</th><th>Régime après visé</th><th>Coupure connue</th></tr></thead><tbody>{proposal.shifts.map(s => <tr key={s.gear} className="border-b border-zinc-800/60"><td className="py-2 text-orange-400">{s.gear} → {s.gear+1}</td><td>{fmt(s.shiftRpm,0)} tr/min</td><td>{fmt(s.afterShiftRpm,0)} tr/min</td><td>{fmt(s.cutMs,0)} ms</td></tr>)}</tbody></table></div>
      <div className="mt-4 border-t border-zinc-800 pt-4 space-y-2">
        <button type="button" onClick={() => saveProposal(proposal)} disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50">
          <Save className="w-4 h-4"/> {saving ? 'Enregistrement…' : 'Enregistrer cette boîte sur la fiche voiture'}
        </button>
        <p className="text-xs text-zinc-500">Remplace les rapports actuels de cette voiture. Les anciens runs conservent leurs propres réglages ; les prochains runs enregistreront cette nouvelle boîte.</p>
        {notice && <p className="text-sm text-emerald-300" role="status">{notice}</p>}
      </div>
      <div className="rounded-lg bg-zinc-800/50 p-3 text-xs text-zinc-300 space-y-2 mt-4">
        <p className="font-semibold">Comment lire cette proposition</p>
        <p>Le calcul ne cherche plus une force moteur. Il utilise directement la plage optimale de la fiche voiture : le passage est proposé en haut de plage, et le rapport suivant est choisi pour faire retomber le moteur en bas de plage.</p>
        <p><b>Exemple :</b> avec une plage de 5 100 à 6 600 tr/min, chaque rapport est étagé pour viser une retombée à 5 100 tr/min après un passage à 6 600 tr/min.</p>
        <p className="text-amber-300">C’est un étagement de départ, pas une prédiction du meilleur temps : seul un nouveau run permettra de confirmer les gains et d’affiner la boîte.</p>
        <p className="font-semibold pt-1">Données utilisées et limites</p>
        {proposal.notes.map((note, i) => <p key={i}>• {note}</p>)}
      </div>
    </section></div>;
  } catch (error) {
    return <section className={panel}><p className="text-sm text-amber-400">{error instanceof Error ? error.message : 'Données insuffisantes pour calculer une proposition.'}</p></section>;
  }
}
