import { useEffect, useState } from 'react';
import { type Car, type TorquePoint, type PowerPoint, type CarCategory } from '../lib/supabase';
import { circumferenceFromDiameterIn } from '../lib/gears';
import { Plus, Trash2, Save, X, CircleAlert } from 'lucide-react';

interface Props { car: Car | null; onSaved: (car: Car) => void; onDeleted: (id: string) => void }
const input = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const emptyCar = (): Car => ({ id: 'draft-' + Date.now(), name: '', category: 'series', class_code: 'D', power_kw: null, torque_nm: null, power_curve: [], gears_count: 6, final_drive: null, ratios: Array(9).fill(Number.NaN), torque_curve: [], max_ecu_rpm: null, shift_time_ms: null, wheel_diameter_in: null });
const num = (v: string) => v.trim() === '' ? null : Number(v);

function CurveEditor<T extends { rpm: number }>(props: { title: string; unit: string; color: string; points: T[]; valueKey: keyof T; onChange: (p: T[]) => void }) {
  const { title, unit, color, points, valueKey, onChange } = props;
  const update = (i: number, key: 'rpm' | keyof T, value: string) => onChange(points.map((p,j) => j !== i ? p : ({ ...p, [key]: value === '' ? 0 : Number(value) })));
  return <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
    <div className="flex items-center justify-between"><h3 className={`font-semibold ${color}`}>{title}</h3><button type="button" onClick={() => onChange([...points, ({ rpm: points.length ? points[points.length-1].rpm + 500 : 1000, [valueKey]: 0 } as T)])} className="text-sm text-zinc-300 hover:text-white flex gap-1 items-center"><Plus className="w-4 h-4"/> Ajouter un point</button></div>
    <p className="text-xs text-zinc-500">Saisis chaque point réellement affiché dans le jeu. Les deux courbes sont indépendantes.</p>
    {points.length === 0 && <p className="text-sm text-zinc-500">Aucun point renseigné.</p>}
    {points.map((p,i) => <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
      <label className="text-xs text-zinc-500">Régime<input type="number" step="10" value={p.rpm || ''} onChange={e=>update(i,'rpm',e.target.value)} placeholder="tr/min" className={input}/></label>
      <label className="text-xs text-zinc-500">{unit}<input type="number" step="any" value={Number(p[valueKey]) || ''} onChange={e=>update(i,valueKey,e.target.value)} placeholder={unit} className={input}/></label>
      <button type="button" onClick={()=>onChange(points.filter((_,j)=>j!==i))} className="mt-5 p-2 text-zinc-500 hover:text-red-400" aria-label="Supprimer le point"><X className="w-4 h-4"/></button>
    </div>)}
  </section>;
}

export default function CarConfig({ car, onSaved, onDeleted }: Props) {
  const [form,setForm] = useState<Car>(car ?? emptyCar());
  const [error,setError] = useState('');
  useEffect(()=>setForm(car ?? emptyCar()),[car]);
  const ratios = Array.from({length:9},(_,i)=>form.ratios?.[i] ?? null);
  const set = (key: keyof Car, value: any) => setForm(f=>({...f,[key]:value}));
  const tireCirc = circumferenceFromDiameterIn(form.wheel_diameter_in ?? 0);
  const categoryLabel = form.category === 'course' ? 'Course' : form.category === 'fun' ? 'Fun' : 'Série';
  const categoryColor = form.category === 'course' ? 'text-orange-400' : form.category === 'fun' ? 'text-emerald-400' : 'text-white';
  function savePreview() { if (!form.name.trim()) { setError('Renseigne le nom de la voiture.'); return; } setError('La fiche est prête pour vérification. La sauvegarde définitive sera activée après la création des tables Supabase.'); }
  return <div className="space-y-6">
    <div className="grid lg:grid-cols-2 gap-6">
      <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <h2 className="font-semibold text-lg">Moteur & voiture</h2>
        <div><label className="block text-sm text-zinc-400 mb-1">Nom de la voiture</label><input value={form.name} onChange={e=>set('name',e.target.value)} placeholder="Ex. GT-R R35" className={input}/></div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm text-zinc-400">Catégorie<select value={form.category ?? 'series'} onChange={e=>set('category',e.target.value as CarCategory)} className={input}><option value="series">Série</option><option value="course">Course</option><option value="fun">Fun</option></select></label>
          <label className="text-sm text-zinc-400">Classe<select value={form.class_code ?? 'D'} onChange={e=>set('class_code',e.target.value)} className={input}>{['D','C','B','B1','A','A1','S','S1','F'].map(c=><option key={c}>{c}</option>)}</select></label>
        </div>
        <div className="rounded-lg bg-zinc-800/70 p-3 flex items-center justify-between"><span className="text-sm text-zinc-400">Identification affichée</span><span className={`font-bold ${categoryColor}`}>{categoryLabel} · {form.class_code}</span></div>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-emerald-400">Puissance max (kW)<input type="number" step="any" value={form.power_kw ?? ''} onChange={e=>set('power_kw',num(e.target.value))} className={input}/></label>
          <label className="text-sm text-orange-400">Couple max (Nm)<input type="number" step="any" value={form.torque_nm ?? ''} onChange={e=>set('torque_nm',num(e.target.value))} className={input}/></label>
        </div>
        <CurveEditor title="Courbe de puissance" unit="Puissance (kW)" color="text-emerald-400" points={form.power_curve ?? []} valueKey="kw" onChange={p=>set('power_curve',p)}/>
        <CurveEditor title="Courbe de couple" unit="Couple (Nm)" color="text-orange-400" points={form.torque_curve ?? []} valueKey="nm" onChange={p=>set('torque_curve',p)}/>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-zinc-400">Régime Max ECU (tr/min)<input type="number" step="10" value={form.max_ecu_rpm ?? ''} onChange={e=>set('max_ecu_rpm',num(e.target.value))} placeholder="Limite propre au moteur" className={input}/></label>
          <label className="text-sm text-zinc-400">Diamètre de roue (pouces)<input type="number" step="0.1" min="0" value={form.wheel_diameter_in ?? ''} onChange={e=>set('wheel_diameter_in',num(e.target.value))} placeholder="Ex. 15" className={input}/></label>
        </div>
        {tireCirc && <p className="text-xs text-emerald-400">Circonférence calculée : {tireCirc.toFixed(3)} m</p>}
      </section>
      <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <h2 className="font-semibold text-lg">Réglage de transmission</h2>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-zinc-400">Rapport final<input type="number" step="0.001" value={form.final_drive ?? ''} onChange={e=>set('final_drive',num(e.target.value))} placeholder="Ex. 3.012" className={input}/></label>
          <label className="text-sm text-zinc-400">Temps de coupure (ms)<input type="number" step="0.1" value={form.shift_time_ms ?? ''} onChange={e=>set('shift_time_ms',num(e.target.value))} placeholder="Propre à la voiture" className={input}/></label>
        </div>
        <label className="block text-sm text-zinc-400">Nombre de rapports utilisés<select value={form.gears_count} onChange={e=>set('gears_count',Number(e.target.value))} className={input}>{Array.from({length:9},(_,i)=>i+1).map(n=><option key={n}>{n}</option>)}</select></label>
        <div><div className="flex items-center justify-between mb-2"><h3 className="font-medium">Rapports de boîte (1 à 9)</h3><span className="text-xs text-zinc-500">{form.gears_count} actifs · 9 conservés</span></div><div className="grid sm:grid-cols-2 gap-3">{ratios.map((r,i)=><label key={i} className={`text-sm ${i<form.gears_count?'text-zinc-300':'text-zinc-600'}`}>Rapport {i+1}{i>=form.gears_count?' · masqué':''}<input type="number" step="0.001" value={Number.isFinite(r) ? r : ''} onChange={e=>set('ratios',ratios.map((v,j)=>j===i?(num(e.target.value) ?? Number.NaN):v))} className={`${input} ${i>=form.gears_count?'opacity-50':''}`}/></label>)}</div></div>
        <div className="rounded-lg border border-zinc-700 p-3 text-xs text-zinc-400">Les rapports masqués restent conservés lorsque tu changes le nombre de vitesses. Ils ne sont simplement pas actifs pour cette configuration.</div>
        <div className="flex gap-2"><button onClick={savePreview} className="flex-1 bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2"><Save className="w-4 h-4"/> Prévisualiser la fiche</button>{car && <button onClick={()=>onDeleted(car.id)} className="px-4 border border-zinc-700 hover:border-red-500 rounded-lg text-sm"><Trash2 className="w-4 h-4"/></button>}</div>
        {error && <p className="text-sm text-amber-400 flex gap-2 items-start"><CircleAlert className="w-4 h-4 shrink-0"/>{error}</p>}
      </section>
    </div>
    <div className="text-xs text-zinc-500">Les champs de la nouvelle fiche sont prêts côté interface. La persistance des nouveaux champs sera branchée après validation de cette interface et création du schéma Supabase.</div>
  </div>;
}
