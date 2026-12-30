import { useEffect, useState } from 'react';
import { supabase, type Car, type TorquePoint, type PowerPoint, type CarCategory } from '../lib/supabase';
import { circumferenceFromDiameterIn } from '../lib/gears';
import { Plus, Trash2, Save, X, CircleAlert, ImagePlus } from 'lucide-react';

interface Props { car: Car | null; onSaved: (car: Car) => void; onDeleted: (id: string) => Promise<void> }
const input = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
const emptyCar = (): Car => ({ id: 'draft-' + Date.now(), name: '', category: 'series', class_code: 'D', power_kw: null, torque_nm: null, power_curve: [], gears_count: 6, final_drive: null, ratios: Array(9).fill(Number.NaN), torque_curve: [], max_ecu_rpm: null, shift_time_ms: null, wheel_diameter_in: null, mass_kg: null, grip_rating: null, reference_speed_1st_kmh: null, optimal_min_rpm: null, optimal_max_rpm: null, engine_curves_image_path: null });
const num = (v: string) => v.trim() === '' ? null : Number(v);

function CurvePreview<T extends { rpm: number }>(props: { points: T[]; valueKey: keyof T; color: string; unit: string }) {
  const valid = props.points
    .map(p => ({ rpm: Number(p.rpm), value: Number(p[props.valueKey]) }))
    .filter(p => Number.isFinite(p.rpm) && Number.isFinite(p.value))
    .sort((a, b) => a.rpm - b.rpm);

  if (valid.length === 0) {
    return <div className="rounded-lg border border-dashed border-zinc-700 p-4 text-center text-xs text-zinc-500">La courbe apparaîtra ici dès qu'au moins un point valide sera renseigné.</div>;
  }

  const width = 640, height = 220, left = 58, right = 18, top = 16, bottom = 38;
  const minX = Math.min(...valid.map(p => p.rpm));
  const maxX = Math.max(...valid.map(p => p.rpm));
  const minY = Math.min(0, ...valid.map(p => p.value));
  const maxY = Math.max(...valid.map(p => p.value));
  const xRange = maxX - minX || 1;
  const yRange = maxY - minY || 1;
  const x = (v: number) => left + ((v - minX) / xRange) * (width - left - right);
  const y = (v: number) => top + (1 - (v - minY) / yRange) * (height - top - bottom);
  const polyline = valid.map(p => `${x(p.rpm)},${y(p.value)}`).join(' ');
  const ticks = [0, 1, 2, 3].map(i => minY + (maxY - minY) * i / 3);

  return <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2">
    <div className="flex items-center justify-between px-2 pt-1 text-xs text-zinc-400">
      <span>Aperçu de la courbe calculée à partir des points saisis</span>
      <span>{valid.length} point{valid.length > 1 ? 's' : ''}</span>
    </div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Courbe de ${props.unit} en fonction du régime moteur`} className="w-full h-auto">
      {ticks.map((tick, i) => <g key={i}>
        <line x1={left} x2={width-right} y1={y(tick)} y2={y(tick)} stroke="#3f3f46" strokeDasharray="4 4"/>
        <text x={left-8} y={y(tick)+4} textAnchor="end" fill="#a1a1aa" fontSize="11">{tick.toFixed(0)}</text>
      </g>)}
      <line x1={left} x2={width-right} y1={height-bottom} y2={height-bottom} stroke="#71717a"/>
      <line x1={left} x2={left} y1={top} y2={height-bottom} stroke="#71717a"/>
      {valid.length > 1 && <polyline points={polyline} fill="none" stroke={props.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>}
      {valid.map((p, i) => <g key={i}>
        <circle cx={x(p.rpm)} cy={y(p.value)} r="4.5" fill={props.color} stroke="#18181b" strokeWidth="1.5"/>
        <title>{p.rpm.toLocaleString('fr-FR')} tr/min · {p.value.toLocaleString('fr-FR')} {props.unit}</title>
      </g>)}
      <text x={(left+width-right)/2} y={height-7} textAnchor="middle" fill="#a1a1aa" fontSize="11">Régime moteur (tr/min)</text>
    </svg>
  </div>;
}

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
    <CurvePreview points={points} valueKey={valueKey} color={color.includes('emerald') ? '#34d399' : '#fb923c'} unit={unit.includes('kW') ? 'kW' : 'Nm'} />
  </section>;
}

export default function CarConfig({ car, onSaved, onDeleted }: Props) {
  const [form,setForm] = useState<Car>(car ?? emptyCar());
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const [curveImage,setCurveImage] = useState<File|null>(null);
  const [curvePreview,setCurvePreview] = useState<string|null>(null);
  const [existingCurveUrl,setExistingCurveUrl] = useState<string|null>(null);
  const [removeCurveImage,setRemoveCurveImage] = useState(false);
  useEffect(()=>{ if(curveImage){ const url=URL.createObjectURL(curveImage); setCurvePreview(url); return ()=>URL.revokeObjectURL(url); } setCurvePreview(null); },[curveImage]);
  useEffect(()=>{ let active=true; const path=car?.engine_curves_image_path; if(path){ supabase.storage.from('car-engine-curves').createSignedUrl(path,3600).then(({data})=>{if(active)setExistingCurveUrl(data?.signedUrl??null);}); } else setExistingCurveUrl(null); return ()=>{active=false;}; },[car?.id,car?.engine_curves_image_path]);
  useEffect(()=>setForm(car ?? emptyCar()),[car]);
  const ratios = Array.from({length:9},(_,i)=>form.ratios?.[i] ?? null);
  const set = (key: keyof Car, value: any) => setForm(f=>({...f,[key]:value}));
  const tireCirc = circumferenceFromDiameterIn(form.wheel_diameter_in ?? 0);
  const categoryLabel = form.category === 'course' ? 'Course' : form.category === 'fun' ? 'Fun' : 'Série';
  const categoryColor = form.category === 'course' ? 'text-orange-400' : form.category === 'fun' ? 'text-emerald-400' : 'text-white';
  async function deleteCar() {
    if (!car) return;
    setError('');
    try { await onDeleted(car.id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Impossible de supprimer cette voiture.'); }
  }

  async function saveCar() {
    setError('');
    if (!form.name.trim()) { setError('Renseigne le nom de la voiture.'); return; }
    if (!Number.isInteger(form.gears_count) || form.gears_count < 4 || form.gears_count > 9) {
      setError('Le nombre de rapports doit être compris entre 4 et 9.'); return;
    }
    if (!form.reference_speed_1st_kmh || form.reference_speed_1st_kmh <= 0) { setError('Renseigne la vitesse de référence au rupteur en 1ʳᵉ.'); return; }
    if (!form.optimal_min_rpm || !form.optimal_max_rpm || form.optimal_min_rpm <= 0 || form.optimal_max_rpm <= form.optimal_min_rpm) { setError('Renseigne une plage optimale valide : le régime maximum doit être supérieur au minimum.'); return; }
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { setError('Ta session a expiré. Reconnecte-toi avant d’enregistrer.'); return; }

    const cleanRatios = Array.from({ length: 9 }, (_, i) => {
      const value = form.ratios?.[i];
      return value != null && Number.isFinite(value) ? value : null;
    });
    let imagePath = removeCurveImage ? null : (form.engine_curves_image_path ?? null);
    if (curveImage) {
      const extension = curveImage.type === 'image/png' ? 'png' : curveImage.type === 'image/webp' ? 'webp' : 'jpg';
      imagePath = `${user.id}/${form.id.startsWith('draft-') ? crypto.randomUUID() : form.id}/courbes.${extension}`;
      const { error: uploadError } = await supabase.storage.from('car-engine-curves').upload(imagePath, curveImage, { upsert: true, contentType: curveImage.type });
      if (uploadError) { setError(`Impossible d'importer la capture : ${uploadError.message}`); return; }
    }
    const payload = {
      name: form.name.trim(),
      reference_speed_1st_kmh: form.reference_speed_1st_kmh,
      optimal_min_rpm: form.optimal_min_rpm,
      optimal_max_rpm: form.optimal_max_rpm,
      engine_curves_image_path: imagePath,
      category: form.category ?? 'series',
      class_code: form.class_code ?? null,
      power_kw: form.power_kw,
      torque_nm: form.torque_nm,
      power_curve: form.power_curve ?? [],
      gears_count: form.gears_count,
      final_drive: form.final_drive,
      ratios: cleanRatios,
      torque_curve: form.torque_curve ?? [],
      max_ecu_rpm: form.max_ecu_rpm ?? null,
      shift_time_ms: form.shift_time_ms,
      wheel_diameter_in: form.wheel_diameter_in,
      mass_kg: form.mass_kg ?? null,
      grip_rating: form.grip_rating ?? null,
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
      setCurveImage(null); setRemoveCurveImage(false);
      setError('Fiche voiture enregistrée avec succès.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible d’enregistrer cette voiture.');
    } finally {
      setSaving(false);
    }
  }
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
          <label className="text-sm text-zinc-400">Vitesse de référence en 1ʳᵉ au rupteur (km/h)<input type="number" min="0.1" step="0.1" value={form.reference_speed_1st_kmh ?? ''} onChange={e=>set('reference_speed_1st_kmh',num(e.target.value))} placeholder="RB 5.000 · RF 5.000" className={input}/></label>
          <label className="text-sm text-zinc-400">Nombre de rapports utilisés<select value={form.gears_count} onChange={e=>set('gears_count',Number(e.target.value))} className={input}>{Array.from({length:6},(_,i)=>i+4).map(n=><option key={n}>{n}</option>)}</select></label>
        </div>
        <p className="text-xs text-zinc-500">Vitesse mesurée en 1ʳᵉ, avec RB = 5.000 et RF = 5.000, au rupteur.</p>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-zinc-400">Plage optimale – minimum (tr/min)<input type="number" min="1" step="10" value={form.optimal_min_rpm ?? ''} onChange={e=>set('optimal_min_rpm',num(e.target.value))} placeholder="Ex. 5100" className={input}/></label>
          <label className="text-sm text-zinc-400">Plage optimale – maximum (tr/min)<input type="number" min="1" step="10" value={form.optimal_max_rpm ?? ''} onChange={e=>set('optimal_max_rpm',num(e.target.value))} placeholder="Ex. 6600" className={input}/></label>
        </div>
        <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
          <div className="flex items-center gap-2"><ImagePlus className="w-4 h-4 text-zinc-400"/><h3 className="font-semibold">Capture des courbes moteur <span className="text-xs font-normal text-zinc-500">(facultatif)</span></h3></div>
          <p className="text-xs text-zinc-500">Une seule image contenant les courbes de couple et de puissance. Formats PNG, JPG ou WEBP, dimensions libres (10 Mo maximum).</p>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0]??null;if(f && f.size>10*1024*1024){setError('La capture doit faire 10 Mo maximum.');e.target.value='';return;}setCurveImage(f);setRemoveCurveImage(false);}} className="block w-full text-sm text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-700 file:px-3 file:py-2 file:text-zinc-100"/>
          {(curvePreview || (!removeCurveImage && existingCurveUrl)) && <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-2"><img src={curvePreview || existingCurveUrl || ''} alt="Capture des courbes moteur" className="mx-auto w-full max-w-[600px] max-h-[450px] object-contain"/></div>}
          {(curvePreview || existingCurveUrl) && <button type="button" onClick={()=>{setCurveImage(null);setRemoveCurveImage(true);setExistingCurveUrl(null);}} className="text-xs text-red-400 hover:text-red-300">Supprimer la capture</button>}
        </section>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-emerald-400">Puissance max (kW)<input type="number" step="any" value={form.power_kw ?? ''} onChange={e=>set('power_kw',num(e.target.value))} className={input}/></label>
          <label className="text-sm text-orange-400">Couple max (Nm)<input type="number" step="any" value={form.torque_nm ?? ''} onChange={e=>set('torque_nm',num(e.target.value))} className={input}/></label>
        </div>
        <CurveEditor title="Courbe de puissance" unit="Puissance (kW)" color="text-emerald-400" points={form.power_curve ?? []} valueKey="kw" onChange={p=>set('power_curve',p)}/>
        <CurveEditor title="Courbe de couple" unit="Couple (Nm)" color="text-orange-400" points={form.torque_curve ?? []} valueKey="nm" onChange={p=>set('torque_curve',p)}/>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm text-zinc-400">Masse (kg)<input type="number" step="1" min="1" value={form.mass_kg ?? ''} onChange={e=>set('mass_kg',num(e.target.value))} placeholder="Ex. 1576" className={input}/></label>
          <label className="text-sm text-zinc-400">Adhérence<input type="number" step="any" min="0" value={form.grip_rating ?? ''} onChange={e=>set('grip_rating',num(e.target.value))} placeholder="Valeur affichée par le jeu" className={input}/></label>
        </div>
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
        <label className="block text-sm text-zinc-400">Nombre de rapports utilisés<select value={form.gears_count} onChange={e=>set('gears_count',Number(e.target.value))} className={input}>{Array.from({length:6},(_,i)=>i+4).map(n=><option key={n}>{n}</option>)}</select></label>
        <div><div className="flex items-center justify-between mb-2"><h3 className="font-medium">Rapports de boîte</h3><span className="text-xs text-zinc-500">{form.gears_count} rapport{form.gears_count > 1 ? 's' : ''}</span></div><div className="grid sm:grid-cols-2 gap-3">{ratios.slice(0, form.gears_count).map((r,i)=><label key={i} className="text-sm text-zinc-300">Rapport {i+1}<input type="number" step="0.001" value={Number.isFinite(r) ? r : ''} onChange={e=>set('ratios',ratios.map((v,j)=>j===i?(num(e.target.value) ?? Number.NaN):v))} className={input}/></label>)}</div></div>
        <div className="rounded-lg border border-zinc-700 p-3 text-xs text-zinc-400">Seuls les rapports utilisés sont affichés. Les autres valeurs sont conservées et réapparaîtront si tu augmentes le nombre de vitesses.</div>
        <div className="flex gap-2"><button onClick={saveCar} disabled={saving} className="flex-1 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2"><Save className="w-4 h-4"/> {saving ? 'Enregistrement…' : 'Enregistrer la fiche'}</button>{car && <button onClick={deleteCar} className="px-4 border border-zinc-700 hover:border-red-500 rounded-lg text-sm"><Trash2 className="w-4 h-4"/></button>}</div>
        {error && <p className="text-sm text-amber-400 flex gap-2 items-start"><CircleAlert className="w-4 h-4 shrink-0"/>{error}</p>}
      </section>
    </div>
    <div className="text-xs text-zinc-500">Les fiches sont enregistrées dans ton espace Supabase privé. Les neuf rapports et les deux courbes sont conservés, même si certains rapports ne sont pas actifs.</div>
  </div>;
}
