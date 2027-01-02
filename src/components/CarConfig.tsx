import { useEffect, useState } from 'react';
import { supabase, type Car, type CarCategory } from '../lib/supabase';
import { Trash2, Save, CircleAlert, CarFront, Pencil } from 'lucide-react';

interface Props { car: Car | null; bestMileTime: number | null; onSaved: (car: Car) => void; onDeleted: (id: string) => Promise<void> }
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

export default function CarConfig({ car, bestMileTime, onSaved, onDeleted }: Props) {
  const [form, setForm] = useState<Car>(car ?? emptyCar());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [imageExtensionIndex, setImageExtensionIndex] = useState(0);

  useEffect(() => setForm(car ?? emptyCar()), [car?.id]);
  const set = (key: keyof Car, value: any) => setForm(f => ({ ...f, [key]: value }));
  // La vitesse de référence est mesurée en 1re avec RB 5.000 et RF 5.000.
  // Le diamètre est donc une caractéristique fixe de la voiture, indépendante du RF utilisé ensuite.
  const calculatedWheelDiameterIn = form.reference_speed_1st_kmh && form.max_ecu_rpm
    ? (form.reference_speed_1st_kmh * 1000 * 5 * 5) / (form.max_ecu_rpm * 60 * Math.PI * 0.0254)
    : null;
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
      wheel_diameter_in: calculatedWheelDiameterIn,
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
      setEditing(false);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible d’enregistrer cette voiture.');
    } finally {
      setSaving(false);
    }
  }

  const [editing, setEditing] = useState(!car);
  const [carImageIndex, setCarImageIndex] = useState(0);
  useEffect(() => { setForm(car ?? emptyCar()); setEditing(!car); setError(''); }, [car?.id]);
  const categoryLabel = form.category === 'course' ? 'Course' : form.category === 'fun' ? 'Fun' : 'Série';
  const carImageBase = car?.name
    ? `/voitures/${encodeURI(curveImageFilename(car.name, car.class_code ?? 'D', car.category ?? 'series'))}`
    : null;
  const carImageUrl = carImageBase && carImageIndex < imageExtensions.length
    ? `${carImageBase}.${['png', 'jpg', 'jpeg', 'webp'][carImageIndex]}`
    : null;
  useEffect(() => setCarImageIndex(0), [car?.id, car?.name, car?.class_code, car?.category]);

  if (car && !editing) {
    return <div className="w-full space-y-5">
      <section className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
        <div className="flex items-center gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/15 text-orange-400"><CarFront className="h-6 w-6"/></div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">Fiche véhicule</h2>
            <p className="text-xs text-zinc-500">Présentation · données techniques enregistrées</p>
          </div>
          <span className="rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-xs font-semibold text-orange-300">{categoryLabel} · Classe {car.class_code || '—'}</span>
        </div>
        <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
          <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-[linear-gradient(to_bottom,_#09090b_0%,_#303030_22%,_#393939_50%,_#303030_78%,_#09090b_100%)] p-3">
            {carImageUrl
              ? <img src={carImageUrl} alt={`Vue de ${car.name}`} onError={() => setCarImageIndex(i => i + 1)} className="max-h-[270px] w-full object-contain"/>
              : <div className="py-12 text-center text-sm text-zinc-600"><CarFront className="mx-auto mb-2 h-12 w-12"/><p>Image du véhicule non disponible</p></div>}
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-400">NitroNation · véhicule sélectionné</p>
              <h3 className="mt-2 text-2xl font-bold leading-tight text-white">{car.name}</h3>
              <p className="mt-2 text-sm text-zinc-400">{categoryLabel} <span className="px-1 text-zinc-600">/</span> Classe {car.class_code || '—'}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3"><p className="text-[11px] uppercase tracking-wide text-zinc-500">Transmission</p><p className="mt-1 font-mono text-2xl font-bold text-zinc-100">{car.gears_count}<span className="ml-1 text-xs font-medium text-zinc-500">rapports</span></p></div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3"><p className="text-[11px] uppercase tracking-wide text-zinc-500">Rupteur</p><p className="mt-1 font-mono text-xl font-bold text-orange-300">{car.max_ecu_rpm ? Number(car.max_ecu_rpm).toLocaleString('fr-FR') : '—'}<span className="ml-1 text-xs font-medium text-zinc-500">tr/min</span></p></div>
              <div className="col-span-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3"><p className="text-[11px] uppercase tracking-wide text-zinc-500">Plage moteur optimale</p><p className="mt-1 font-mono text-lg font-semibold text-emerald-300">{car.optimal_min_rpm && car.optimal_max_rpm ? `${Number(car.optimal_min_rpm).toLocaleString('fr-FR')} – ${Number(car.optimal_max_rpm).toLocaleString('fr-FR')} tr/min` : 'Non renseignée'}</p></div>
              <div className="col-span-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3"><p className="text-[11px] uppercase tracking-wide text-zinc-500">Meilleur temps au mile</p><p className="mt-1 font-mono text-lg font-semibold text-sky-300">{bestMileTime != null ? `${bestMileTime.toFixed(3)} s` : 'Aucun run enregistré'}</p></div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-zinc-800 bg-zinc-950/40 px-5 py-4">
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-orange-400"><Pencil className="h-4 w-4"/> Modifier la fiche</button>
        </div>
      </section>
    </div>;
  }

  return <div className="w-full space-y-5">
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 sm:p-6 space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{car ? 'Modifier le véhicule' : 'Nouvelle voiture'}</h2>
        <p className="mt-1 text-sm text-zinc-500">Renseigne les caractéristiques nécessaires à la simulation du mile.</p>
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
          <h3 className="font-medium">Données physiques</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm text-zinc-300">
              Masse du véhicule (kg)
              <input type="number" min="1" step="1" value={form.mass_kg ?? ''} onChange={e => set('mass_kg', num(e.target.value))} placeholder="Ex. 1450" className={input}/>
            </label>
            <label className="block text-sm text-zinc-300">
              Diamètre des roues (pouces)
              <input type="text" readOnly value={calculatedWheelDiameterIn != null && Number.isFinite(calculatedWheelDiameterIn) ? calculatedWheelDiameterIn.toFixed(2) : ''} placeholder="Calculé automatiquement" className={`${input} cursor-not-allowed text-sky-300`}/>
            </label>
          </div>
          <p className="text-xs text-zinc-500">Le diamètre est calculé une fois à partir de la vitesse de référence en 1ʳᵉ au rupteur et du régime du rupteur, avec RB = 5.000 et RF = 5.000. Il ne varie pas lorsque tu modifies le RF pour tes réglages.</p>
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
            <h3 className="font-medium">Courbes moteur</h3>
            <p className="mt-1 text-xs text-zinc-500">Renseigne le couple et la puissance tous les 1 000 tr/min, à partir de 2 000 tr/min jusqu’au rupteur.</p>
          </div>
          {curveImageUrl
            ? <img src={curveImageUrl} alt={`Courbes moteur de ${form.name}`} onError={() => setImageExtensionIndex(i => i + 1)} className="mx-auto block w-full max-w-[600px] h-[450px] rounded-lg border border-zinc-800 bg-zinc-950 object-contain"/>
            : <div className="rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-5 text-center text-sm text-zinc-500">
                Aucune capture associée à cette voiture pour le moment.
              </div>}
          <p className="text-xs text-zinc-600">Image à placer dans <code className="text-zinc-400">public/courbes-moteur/</code> avec le nom <code className="text-zinc-400">{curveImageFilename(form.name || 'Nom de la voiture', form.class_code ?? 'D', form.category ?? 'series')}.jpg</code>. Les espaces et les accents sont acceptés ; les formats JPG, JPEG, PNG et WEBP sont reconnus.</p>
          {(() => {
            const limiter = Number(form.max_ecu_rpm) || 0;
            const rpms = limiter >= 2000
              ? [...Array.from({ length: Math.floor((limiter - 2000) / 1000) + 1 }, (_, i) => 2000 + i * 1000), ...(limiter % 1000 !== 0 ? [limiter] : [])]
              : [];
            const torqueValues = new Map((form.torque_curve ?? []).map(point => [Number(point.rpm), point.nm]));
            const powerValues = new Map((form.power_curve ?? []).map(point => [Number(point.rpm), point.kw]));
            const updateCurveValue = (rpm: number, kind: 'torque' | 'power', raw: string) => {
              const value = raw.trim() === '' ? null : Number(raw);
              if (value !== null && !Number.isFinite(value)) return;
              if (kind === 'torque') {
                const next = (form.torque_curve ?? []).filter(point => point.rpm !== rpm);
                if (value !== null) next.push({ rpm, nm: value });
                set('torque_curve', next.sort((a, b) => a.rpm - b.rpm));
              } else {
                const next = (form.power_curve ?? []).filter(point => point.rpm !== rpm);
                if (value !== null) next.push({ rpm, kw: value });
                set('power_curve', next.sort((a, b) => a.rpm - b.rpm));
              }
            };
            return <div className="mt-4 space-y-2">
              <div className="overflow-x-auto rounded-lg border border-zinc-800">
                <table className="w-full min-w-[420px] text-sm">
                  <tbody>
                    <tr className="bg-zinc-950">
                      <th className="sticky left-0 bg-zinc-950 px-3 py-3 text-left font-semibold text-zinc-400">Régime</th>
                      {rpms.map(rpm => <th key={rpm} className="px-3 py-3 text-center font-mono text-zinc-300">{rpm.toLocaleString('fr-FR')}</th>)}
                    </tr>
                    <tr className="border-t border-zinc-800">
                      <th className="sticky left-0 bg-zinc-900 px-3 py-3 text-left font-semibold text-orange-400">Nm</th>
                      {rpms.map(rpm => <td key={rpm} className="px-2 py-2"><input aria-label={`Couple à ${rpm} tr/min (Nm)`} type="number" min="0" step="1" value={torqueValues.get(rpm) ?? ''} onChange={e => updateCurveValue(rpm, 'torque', e.target.value)} className="w-24 rounded-md border border-orange-500/30 bg-zinc-950 px-2 py-2 text-center font-mono text-orange-300 focus:outline-none focus:ring-2 focus:ring-orange-500" placeholder="Nm"/></td>)}
                    </tr>
                    <tr className="border-t border-zinc-800">
                      <th className="sticky left-0 bg-zinc-900 px-3 py-3 text-left font-semibold text-emerald-400">kW</th>
                      {rpms.map(rpm => <td key={rpm} className="px-2 py-2"><input aria-label={`Puissance à ${rpm} tr/min (kW)`} type="number" min="0" step="1" value={powerValues.get(rpm) ?? ''} onChange={e => updateCurveValue(rpm, 'power', e.target.value)} className="w-24 rounded-md border border-emerald-500/30 bg-zinc-950 px-2 py-2 text-center font-mono text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500" placeholder="kW"/></td>)}
                    </tr>
                  </tbody>
                </table>
              </div>
              {rpms.length === 0
                ? <p className="text-xs text-amber-400">Renseigne d’abord le régime du rupteur (au moins 2 000 tr/min) pour générer le tableau.</p>
                : <p className="text-xs text-zinc-500">La dernière colonne correspond exactement au rupteur si celui-ci n’est pas un multiple de 1 000. Les valeurs saisies sont enregistrées avec la voiture.</p>}
            </div>;
          })()}
        </div>
      </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-zinc-800 pt-4">
        <button type="button" onClick={saveCar} disabled={saving} className="flex-1 min-w-48 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2">
          <Save className="w-4 h-4"/> {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}
        </button>
        {car && <button type="button" onClick={deleteCar} className="px-4 border border-zinc-700 hover:border-red-500 rounded-lg text-sm" title="Supprimer la voiture">
          <Trash2 className="w-4 h-4"/>
        </button>}
      </div>
      {error && <p className="text-sm text-amber-400 flex gap-2 items-start"><CircleAlert className="w-4 h-4 shrink-0"/>{error}</p>}
    </section>
  </div>;
}