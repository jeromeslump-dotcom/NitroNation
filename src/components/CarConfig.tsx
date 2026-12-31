import { useEffect, useState } from 'react';
import { supabase, type Car, type CarCategory } from '../lib/supabase';
import { Trash2, Save, CircleAlert } from 'lucide-react';

interface Props { car: Car | null; onSaved: (car: Car) => void; onDeleted: (id: string) => Promise<void> }
const input = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const emptyCar = (): Car => ({
  id: 'draft-' + Date.now(),
  name: '',
  category: 'series',
  class_code: 'D',
  power_kw: null,
  torque_nm: null,
  power_curve: [],
  gears_count: 6,
  final_drive: null,
  ratios: Array(9).fill(Number.NaN),
  torque_curve: [],
  max_ecu_rpm: null,
  shift_time_ms: null,
  wheel_diameter_in: null,
  mass_kg: null,
  grip_rating: null,
  reference_speed_1st_kmh: null,
  optimal_min_rpm: null,
  optimal_max_rpm: null,
  engine_curves_image_path: null
});
const num = (v: string) => v.trim() === '' ? null : Number(v);
const curveImageFilename = (name: string, classCode: string, category: CarCategory) => {
  const categoryLabel = category === 'course' ? 'Course' : category === 'fun' ? 'Fun' : 'Série';
  // Accepte un nom saisi avec ou sans le suffixe classe/catégorie déjà ajouté.
  const baseName = name.trim().replace(/\s-\s(?:D|C|B1?|A1?|S1?|F)\s-\s(?:Série|Course|Fun)$/i, '');
  return `${baseName} - ${classCode} - ${categoryLabel}`;
};
const imageExtensions = ['jpg', 'jpeg', 'png', 'webp'];

export default function CarConfig({ car, onSaved, onDeleted }: Props) {
  const [form, setForm] = useState<Car>(car ?? emptyCar());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [imageExtensionIndex, setImageExtensionIndex] = useState(0);

  useEffect(() => setForm(car ?? emptyCar()), [car]);
  const set = (key: keyof Car, value: any) => setForm(f => ({ ...f, [key]: value }));
  const curveImageBase = form.name.trim()
    ? `/courbes-moteur/${encodeURI(curveImageFilename(form.name, form.class_code ?? 'D', form.category ?? 'series'))}`
    : null;
  const curveImageUrl = curveImageBase && imageExtensionIndex < imageExtensions.length
    ? `${curveImageBase}.${imageExtensions[imageExtensionIndex]}`
    : null;
  useEffect(() => setImageExtensionIndex(0), [curveImageBase]);

  async function deleteCar() {
    if (!car) return;
    setError('');
    try {
      await onDeleted(car.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de supprimer cette voiture.');
    }
  }

  async function saveCar() {
    setError('');
    if (!form.name.trim()) { setError('Renseigne le nom de la voiture.'); return; }
    if (!Number.isInteger(form.gears_count) || form.gears_count < 4 || form.gears_count > 9) {
      setError('Le nombre de rapports doit être compris entre 4 et 9.'); return;
    }
    if (!form.reference_speed_1st_kmh || form.reference_speed_1st_kmh <= 0) {
      setError('Renseigne la vitesse de référence au rupteur en 1ʳᵉ.'); return;
    }
    if (!form.max_ecu_rpm || form.max_ecu_rpm <= 0) {
      setError('Renseigne le régime du rupteur.'); return;
    }
    if (!form.optimal_min_rpm || !form.optimal_max_rpm || form.optimal_min_rpm <= 0 || form.optimal_max_rpm <= form.optimal_min_rpm) {
      setError('Renseigne une plage optimale valide : le régime maximum doit être supérieur au minimum.'); return;
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setError('Ta session a expiré. Reconnecte-toi avant d’enregistrer.'); return; }

    const cleanRatios = Array.from({ length: 9 }, (_, i) => {
      const value = form.ratios?.[i];
      return value != null && Number.isFinite(value) ? value : null;
    });
    const payload = {
      name: form.name.trim(),
      category: form.category ?? 'series',
      class_code: form.class_code ?? 'D',
      gears_count: form.gears_count,
      reference_speed_1st_kmh: form.reference_speed_1st_kmh,
      optimal_min_rpm: form.optimal_min_rpm,
      optimal_max_rpm: form.optimal_max_rpm,
      // Les anciennes données techniques sont conservées sans encombrer la fiche voiture.
      power_kw: form.power_kw,
      torque_nm: form.torque_nm,
      power_curve: form.power_curve ?? [],
      final_drive: form.final_drive,
      ratios: cleanRatios,
      torque_curve: form.torque_curve ?? [],
      max_ecu_rpm: form.max_ecu_rpm ?? null,
      shift_time_ms: form.shift_time_ms,
      wheel_diameter_in: form.wheel_diameter_in,
      mass_kg: form.mass_kg ?? null,
      grip_rating: form.grip_rating ?? null,
      engine_curves_image_path: form.engine_curves_image_path ?? null,
      updated_at: new Date().toISOString()
    };

    setSaving(true);
    try {
      const isExisting = !form.id.startsWith('draft-');
      const result = isExisting
        ? await supabase.from('cars').update(payload).eq('id', form.id).eq('user_id', user.id).select('*').single()
        : await supabase.from('cars').insert({ ...payload, user_id: user.id }).select('*').single();
      if (result.error) throw result.error;
      if (!result.data) throw new Error('Supabase n’a retourné aucune fiche enregistrée.');
      onSaved(result.data as Car);
      setError('Fiche voiture enregistrée avec succès.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible d’enregistrer cette voiture.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="w-full space-y-5">
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 sm:p-6 space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Fiche voiture</h2>
        <p className="mt-1 text-sm text-zinc-500">Les informations indispensables au calculateur de démultiplication.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)] gap-6">
      <div className="min-w-0 space-y-4">
        <label className="block text-sm text-zinc-300">
          Nom de la voiture
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Ex. Bugatti Chiron" className={input}/>
        </label>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm text-zinc-300">
            Catégorie
            <select value={form.category ?? 'series'} onChange={e => set('category', e.target.value as CarCategory)} className={input}>
              <option value="series">Série</option>
              <option value="course">Course</option>
              <option value="fun">Fun</option>
            </select>
          </label>
          <label className="block text-sm text-zinc-300">
            Classe
            <select value={form.class_code ?? 'D'} onChange={e => set('class_code', e.target.value)} className={input}>
              {['D','C','B','B1','A','A1','S','S1','F'].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>

        <div className="border-t border-zinc-800 pt-4 space-y-3">
          <h3 className="font-medium">Transmission et régime moteur</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm text-zinc-300">
              Nombre de rapports
              <select value={form.gears_count} onChange={e => set('gears_count', Number(e.target.value))} className={input}>
                {Array.from({ length: 6 }, (_, i) => i + 4).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="block text-sm text-zinc-300">
              Temps de coupure (ms)
              <input type="number" min="0" step="1" value={form.shift_time_ms ?? ''} onChange={e => set('shift_time_ms', num(e.target.value))} placeholder="Ex. 259" className={input}/>
            </label>
            <label className="block text-sm text-zinc-300">
              Vitesse de référence en 1ʳᵉ au rupteur (km/h)
              <input type="number" min="0.1" step="0.1" value={form.reference_speed_1st_kmh ?? ''} onChange={e => set('reference_speed_1st_kmh', num(e.target.value))} placeholder="Ex. 35" className={input}/>
            </label>
            <label className="block text-sm text-zinc-300">
              Régime du rupteur (tr/min)
              <input type="number" min="1" step="10" value={form.max_ecu_rpm ?? ''} onChange={e => set('max_ecu_rpm', num(e.target.value))} placeholder="Ex. 7000" className={input}/>
            </label>
          </div>
          <p className="text-xs text-zinc-500">Vitesse mesurée en 1ʳᵉ avec RB = 5.000 et RF = 5.000, jusqu’au régime du rupteur indiqué.</p>
        </div>

        <div className="border-t border-zinc-800 pt-4 space-y-3">
          <h3 className="font-medium">Plage de régime optimale</h3>
          <p className="text-xs text-zinc-500">La plage dans laquelle le moteur doit retomber après chaque changement de rapport.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm text-zinc-300">
              Régime minimum (tr/min)
              <input type="number" min="1" step="10" value={form.optimal_min_rpm ?? ''} onChange={e => set('optimal_min_rpm', num(e.target.value))} placeholder="Ex. 5100" className={input}/>
            </label>
            <label className="block text-sm text-zinc-300">
              Régime maximum (tr/min)
              <input type="number" min="1" step="10" value={form.optimal_max_rpm ?? ''} onChange={e => set('optimal_max_rpm', num(e.target.value))} placeholder="Ex. 6600" className={input}/>
            </label>
          </div>
        </div>

      </div>
      <div className="min-w-0 border-t xl:border-t-0 xl:border-l border-zinc-800 pt-5 xl:pt-0 xl:pl-6 space-y-3">
        <div className="border-t border-zinc-800 pt-4 space-y-3">
          <div>
            <h3 className="font-medium">Capture des courbes moteur <span className="text-xs font-normal text-zinc-500">· facultative</span></h3>
            <p className="mt-1 text-xs text-zinc-500">Une seule image contenant les courbes de couple (Nm) et de puissance (kW).</p>
          </div>
          {curveImageUrl
            ? <img src={curveImageUrl} alt={`Courbes moteur de ${form.name}`} onError={() => setImageExtensionIndex(i => i + 1)} className="mx-auto block w-full max-w-[600px] h-[450px] rounded-lg border border-zinc-800 bg-zinc-950 object-contain"/>
            : <div className="rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-5 text-center text-sm text-zinc-500">
                Aucune capture associée à cette voiture pour le moment.
              </div>}
          <p className="text-xs text-zinc-600">Image à placer dans <code className="text-zinc-400">public/courbes-moteur/</code> avec le nom <code className="text-zinc-400">{curveImageFilename(form.name || 'Nom de la voiture', form.class_code ?? 'D', form.category ?? 'series')}.jpg</code>. Les espaces et les accents sont acceptés ; les formats JPG, JPEG, PNG et WEBP sont reconnus.</p>
        </div>
      </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-zinc-800 pt-4">
        <button type="button" onClick={saveCar} disabled={saving} className="flex-1 min-w-48 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2">
          <Save className="w-4 h-4"/> {saving ? 'Enregistrement…' : 'Enregistrer la fiche'}
        </button>
        {car && <button type="button" onClick={deleteCar} className="px-4 border border-zinc-700 hover:border-red-500 rounded-lg text-sm" title="Supprimer la voiture">
          <Trash2 className="w-4 h-4"/>
        </button>}
      </div>
      {error && <p className="text-sm text-amber-400 flex gap-2 items-start"><CircleAlert className="w-4 h-4 shrink-0"/>{error}</p>}
    </section>
  </div>;
}
