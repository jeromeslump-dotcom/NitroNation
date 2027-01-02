import { supabase, type Car, type Run } from '../lib/supabase';
import { optimizeCarSetup } from '../lib/optimizer';
import { useState } from 'react';
import { Activity, CheckCircle2, AlertTriangle, Save, ClipboardList } from 'lucide-react';

interface Props { car: Car | null; runs: Run[]; targetVmax: string; onCarUpdated: (car: Car) => void; onGoToRuns: () => void }
const panel = "bg-zinc-900 border border-zinc-800 rounded-xl p-5";
const fmt = (value:number|null|undefined,digits=3) => value==null||!Number.isFinite(Number(value))?'—':Number(value).toFixed(digits).replace('.',',');
const read=(value:string)=>{const n=Number(value.replace(',','.'));return value.trim()&&Number.isFinite(n)&&n>0?n:null;};
const signed=(value:number|null,digits:number)=>value==null?'—':`${value>0?'+':''}${fmt(value,digits)}`;

export default function EngineerAnalysis({car,runs,targetVmax,onCarUpdated,onGoToRuns}:Props) {
  const [savingBox,setSavingBox]=useState(false);
  const [saveMessage,setSaveMessage]=useState('');
  if(!car)return <section className={panel}><h2 className="font-semibold text-lg">Analyse de l’ingénieur</h2><p className="text-sm text-zinc-400 mt-2">Sélectionne une voiture pour lancer l’analyse.</p></section>;
  async function saveProposedBox(proposal: ReturnType<typeof optimizeCarSetup>) {
    if (!car) return;
    setSavingBox(true);
    setSaveMessage('');
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('Ta session a expiré. Reconnecte-toi avant d’enregistrer.');
      const ratios = Array.from({ length: 9 }, (_, i) => i < proposal.gears.length ? proposal.gears[i] : null);
      const { data, error } = await supabase.from('cars')
        .update({ gears_count: proposal.gears.length, final_drive: proposal.finalDrive, ratios, updated_at: new Date().toISOString() })
        .eq('id', car.id).eq('user_id', user.id).select('*').single();
      if (error) throw error;
      if (!data) throw new Error('La boîte proposée n’a pas été retournée par la base.');
      onCarUpdated(data as Car);
      onGoToRuns();
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : 'Impossible d’enregistrer la boîte proposée.');
    } finally {
      setSavingBox(false);
    }
  }
  const target=read(targetVmax);
  if(!target)return <section className={panel}><div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-400"/><h2 className="font-semibold text-lg">Analyse de l’ingénieur — {car.name}</h2></div><p className="mt-3 text-sm text-zinc-400">Renseigne d’abord la Vmax souhaitée dans l’onglet Démultiplication. L’ingénieur utilisera cette cible, le dernier run réel et son régime d’arrivée pour calculer un RF compatible avec les deux contraintes.</p></section>;
  try {
    const proposal=optimizeCarSetup(car,runs,target);
    const comparison=proposal.comparison;
    return <div className="space-y-6">
      <section className={panel}>
        <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-400"/><div><h2 className="font-semibold text-lg">Analyse de l’ingénieur — {car.name}</h2><p className="text-xs text-zinc-500">RF calculé à partir du dernier run réel, avec respect des limites du jeu (1 à 5) et du régime d’arrivée.</p></div></div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm mt-5">
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">RF du run de référence</p><p className="font-semibold mt-1">{fmt(proposal.referenceFinalDrive)}</p></div>
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">RF proposé</p><p className="font-semibold mt-1 text-sky-300">{fmt(proposal.finalDrive)}</p></div>
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Objectif Vmax</p><p className="font-semibold mt-1">{fmt(proposal.targetVmax,1)} km/h</p></div>
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Vmax réelle de référence</p><p className="font-semibold mt-1">{fmt(proposal.measuredVmax,1)} km/h</p></div>
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Run de référence</p><p className="font-semibold mt-1">{proposal.referenceRun}</p></div>
          <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Temps réel de référence</p><p className="font-semibold mt-1">{fmt(proposal.referenceTime)} s</p></div>
        </div>
        <p className="mt-4 rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 text-sm text-sky-200">Objectif : {proposal.targetVmax>proposal.measuredVmax?'augmenter':proposal.targetVmax<proposal.measuredVmax?'réduire':'conserver'} la Vmax de <b>{fmt(proposal.measuredVmax,1)} à {fmt(proposal.targetVmax,1)} km/h</b>.</p>
        <div className={`mt-3 rounded-lg border p-3 text-sm ${proposal.rpmConflict?'border-amber-700/70 bg-amber-950/20':'border-emerald-900/70 bg-emerald-950/20'}`}>
          <p className="font-semibold">{proposal.rpmConflict?'⚠️ Objectif hors contraintes':'✓ Les objectifs sont compatibles'}</p>
          <div className="mt-2 grid sm:grid-cols-2 gap-2 text-xs">
            <p>RF demandé par la Vmax : <b className="font-mono">{fmt(proposal.targetFinalDrive)}</b></p>
            <p>RF retenu avec la contrainte régime : <b className="font-mono">{fmt(proposal.finalDrive)}</b></p>
            <p>Régime actuel à l’arrivée : <b>{fmt(proposal.arrivalRpm,0)} tr/min</b></p>
            <p>Régime estimé avec le RF proposé : <b>{fmt(proposal.predictedArrivalRpm,0)} tr/min</b></p>
            <p>Vmax estimée avec le RF retenu : <b>{fmt(proposal.predictedVmax,1)} km/h</b></p>
            <p>Plage optimale : <b>{fmt(car.optimal_min_rpm,0)}–{fmt(car.optimal_max_rpm,0)} tr/min</b></p>
          </div>
          <p className="mt-2 text-xs text-zinc-300">{proposal.rpmConflict?'Le RF nécessaire pour atteindre exactement la Vmax demandée sort des limites du jeu ou de la plage de régime admissible. Le calculateur conserve un RF légal (entre 1 et 5), estime la Vmax correspondante et affiche l’écart à la cible.':'Le RF calculé respecte les limites du jeu et la plage de régime à l’arrivée.'}</p>
        </div>
        <div className={`mt-3 rounded-lg border p-4 text-sm ${proposal.diagnosis.level==='limit'?'border-red-800/70 bg-red-950/20':proposal.diagnosis.level==='weak'?'border-amber-800/70 bg-amber-950/20':proposal.diagnosis.level==='good'?'border-emerald-800/70 bg-emerald-950/20':'border-zinc-700 bg-zinc-800/40'}`}>
          <p className="font-semibold">🔎 Capacité du moteur à exploiter la transmission — {proposal.diagnosis.title}</p>
          <p className="mt-2 text-zinc-300">{proposal.diagnosis.detail}</p>
          <div className="mt-3 grid sm:grid-cols-2 gap-2 text-xs text-zinc-300">
            <p>Essais exploitables : <b>{proposal.diagnosis.comparableRuns}</b></p>
            <p>Accélération moyenne après le dernier passage : <b>{fmt(proposal.diagnosis.endAcceleration,2)} m/s²</b></p>
          </div>
          {proposal.diagnosis.evidence.map((item,i)=><p key={i} className="mt-2 text-xs text-zinc-400">• {item}</p>)}
          <p className="mt-3 text-xs text-zinc-500">Tous les runs sont pris en compte, y compris ceux avec patinage ou cabrage : ces comportements font partie des limites réelles de la voiture. Le diagnostic cherche à distinguer deux cas propres à chaque moteur : atteindre trop tôt sa limite de régime, ou ne plus avoir assez de puissance pour tirer un rapport plus long sur la distance du mile. Les régimes de lancement et les conditions de course peuvent toutefois influencer la comparaison.</p>
        </div>
        <div className="mt-3 rounded-lg border border-orange-900/60 bg-orange-950/15 p-4 text-sm">
          <p className="font-semibold text-orange-300">🚦 Recommandation de l’ingénieur — comportement au départ</p>
          {proposal.launchFeedback==='spin' ? <p className="mt-2 text-zinc-300">Patinage détecté : le départ étant aléatoire, ne cherche pas à régler le régime de lancement. Allonge légèrement la 1ʳᵉ (RB plus faible) pour calmer la motricité et limiter le patinage.</p>
          : proposal.launchFeedback==='wheelie' ? <p className="mt-2 text-zinc-300">Cabrage détecté : le départ étant aléatoire, ne cherche pas à régler le régime de lancement. Allonge légèrement la 1ʳᵉ (RB plus faible) pour rendre la motricité plus progressive et limiter le cabrage.</p>
          : proposal.launchFeedback==='weak' ? <p className="mt-2 text-zinc-300">Manque d’accélération au départ : comme le régime de lancement est aléatoire, ne cherche pas à le modifier. Raccourcis légèrement la 1ʳᵉ (RB plus élevé) pour améliorer la reprise et donner davantage de répondant au départ.</p>
          : proposal.launchFeedback==='good' ? <p className="mt-2 text-zinc-300">Départ jugé bon : conserve le réglage actuel de la 1ʳᵉ. L’ingénieur peut alors se concentrer sur l’étagement des rapports suivants et la Vmax.</p>
          : <p className="mt-2 text-zinc-400">Le comportement au départ n’est pas renseigné. Ajoute cette observation dans le prochain run pour obtenir une recommandation de lancement adaptée.</p>}
          <p className="mt-2 text-xs text-zinc-500">Le régime de lancement n’est pas une consigne de réglage : il est variable/aléatoire en course. L’ingénieur agit donc sur la démultiplication de 1ʳᵉ, puis le résultat doit être vérifié sur plusieurs essais.</p>
          <p className="mt-2 text-xs text-orange-200">RB de 1ʳᵉ réellement intégré à la boîte proposée : <b className="font-mono">{fmt(proposal.rows[0]?.rb)}</b>.</p>
        </div>
        <h3 className="font-semibold mt-5 mb-2">Boîte proposée — résultats</h3>
        <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-3 pr-3">Rapport</th><th className="pr-3">RB</th><th className="pr-3">RF</th><th className="pr-3">DT</th><th className="pr-3">RP après passage</th><th>Vmax au rupteur</th></tr></thead><tbody>{proposal.rows.map((row,i)=><tr key={row.gear} className="border-b border-zinc-800/60"><td className="py-3 pr-3 text-orange-300">{row.gear}{row.gear===1?'ʳᵉ':'ᵉ'}</td><td className="pr-3 font-mono text-sky-300">{fmt(row.rb)}</td><td className="pr-3 font-mono text-sky-300">{fmt(row.rf)}</td><td className="pr-3 font-mono">{fmt(row.dt)}</td><td className="pr-3 font-mono">{i===0?'Départ':fmt(row.rpmAfter,0)+' tr/min'}</td><td className="font-mono text-emerald-300">{fmt(row.vmax,1)} km/h</td></tr>)}</tbody></table></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-zinc-500 border-b border-zinc-800"><th className="py-2">Passage</th><th>Régime avant</th><th>Régime après visé</th><th>Coupure connue</th></tr></thead><tbody>{proposal.shifts.map(s=><tr key={s.gear} className="border-b border-zinc-800/60"><td className="py-2 text-orange-400">{s.gear} → {s.gear+1}</td><td>{fmt(s.shiftRpm,0)} tr/min</td><td>{fmt(s.afterShiftRpm,0)} tr/min</td><td>{fmt(s.cutMs,0)} ms</td></tr>)}</tbody></table></div>
      </section>
      <section className={panel+' space-y-3'}>
        <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-sky-400"/><h3 className="font-semibold">Vérification après essai</h3></div>
        <p className="text-sm text-zinc-400">Enregistre d’abord la boîte calculée sur la fiche voiture. Tu pourras ensuite saisir ton essai dans Runs : le nouveau run conservera automatiquement ce RF et ces rapports.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={()=>saveProposedBox(proposal)} disabled={savingBox} className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-orange-400 disabled:opacity-50"><Save className="w-4 h-4"/>{savingBox?'Enregistrement…':'Enregistrer la boîte proposée'}</button>
          <button type="button" onClick={onGoToRuns} disabled={savingBox} className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-700 px-4 py-2.5 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-50"><ClipboardList className="w-4 h-4"/>Aller aux runs</button>
        </div>
        {saveMessage&&<p className="text-sm text-amber-400">{saveMessage}</p>}
        {comparison ? <>
          <p className="text-sm text-zinc-400">Comparaison du run le plus récent avec le meilleur run antérieur utilisant une boîte différente.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Écart de Vmax</p><p className={`text-xl font-bold mt-1 ${(comparison.vmaxDelta??0)>=0?'text-emerald-300':'text-amber-300'}`}>{signed(comparison.vmaxDelta,1)} km/h</p><p className="text-xs text-zinc-500 mt-1">Référence {fmt(comparison.reference.vmax_kmh,1)} → test {fmt(comparison.test.vmax_kmh,1)} km/h</p></div>
            <div className="rounded-lg bg-zinc-800/60 p-3"><p className="text-xs text-zinc-500">Écart de temps au mile</p><p className={`text-xl font-bold mt-1 ${(comparison.timeDelta??0)<=0?'text-emerald-300':'text-amber-300'}`}>{signed(comparison.timeDelta,3)} s</p><p className="text-xs text-zinc-500 mt-1">Référence {fmt(comparison.reference.final_time_s)} → test {fmt(comparison.test.final_time_s)} s</p></div>
          </div>
          <p className="flex items-start gap-2 text-sm text-zinc-300">{(comparison.timeDelta??0)<=0?<CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"/>:<AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"/>}{(comparison.timeDelta??0)<0?'Le nouveau run est plus rapide.':(comparison.timeDelta??0)>0?'Le nouveau run est plus lent malgré le changement de boîte.':'Le temps au mile est identique.'} La Vmax mesurée permet aussi de vérifier si le RF a atteint la cible.</p>
        </>:<p className="text-sm text-zinc-400">Après avoir enregistré un nouveau run avec la boîte testée, cette zone comparera sa Vmax et son temps au mile avec un run antérieur utilisant une autre transmission. Elle affichera les écarts réels, pas des gains inventés.</p>}
      </section>
      <section className={panel+' text-xs text-zinc-400 space-y-2'}><p className="font-semibold text-zinc-200">Méthode et limites</p>{proposal.notes.map((note,i)=><p key={i}>• {note}</p>)}<p className="text-amber-300">La Vmax proposée est une estimation proportionnelle calibrée sur le run. Le temps au mile ne sera connu qu’après essai ; la comparaison ci-dessus utilisera les mesures réelles.</p></section>
    </div>;
  } catch(error) {
    return <section className={panel}><p className="text-sm text-amber-400">{error instanceof Error?error.message:'Données insuffisantes pour calculer une proposition.'}</p></section>;
  }
}