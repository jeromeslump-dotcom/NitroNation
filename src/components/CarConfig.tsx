import { useEffect, useState } from 'react';
import { supabase, type Car, type TorquePoint } from '../lib/supabase';
import { circumferenceFromDiameterIn } from '../lib/gears';
import { Plus, Trash2, Save, X, CircleAlert } from 'lucide-react';

interface Props {
  car: Car | null;
  onSaved: (car: Car) => void;
  onDeleted: (id: string) => void;
}

const EMPTY = {
  name: '',
  power_kw: '',
  torque_nm: '',
  gears_count: 6,
  final_drive: '',
  vmax_kmh: '',
  rpm_at_vmax: '',
  shift_time_ms: '',
  wheel_diameter_in: '',
};

export default function CarConfig({ car, onSaved, onDeleted }: Props) {
  const [form, setForm] = useState(EMPTY);
  const [ratios, setRatios] = useState<string[]>([]);
  const [curve, setCurve] = useState<TorquePoint[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (car) {
      setForm({
        name: car.name,
        power_kw: car.power_kw?.toString() ?? '',
        torque_nm: car.torque_nm?.toString() ?? '',
        gears_count: car.gears_count,
        final_drive: car.final_drive?.toString() ?? '',
        vmax_kmh: car.vmax_kmh?.toString() ?? '',
        rpm_at_vmax: car.rpm_at_vmax?.toString() ?? '',
        shift_time_ms: car.shift_time_ms?.toString() ?? '',
        wheel_diameter_in: car.wheel_diameter_in?.toString() ?? '',
      });
      const r = car.ratios.length ? car.ratios : Array(car.gears_count).fill('');
      setRatios(r.map((v) => v.toString()));
      setCurve(car.torque_curve ?? []);
    } else {
      setForm(EMPTY);
      setRatios(Array(6).fill(''));
      setCurve([]);
    }
  }, [car]);

  const gearCount = Math.min(9, Math.max(4, Number(form.gears_count) || 6));

  function setGearCount(n: number) {
    setForm((f) => ({ ...f, gears_count: n }));
    setRatios((prev) => {
      const next = [...prev];
      while (next.length < n) next.push('');
      return next.slice(0, n);
    });
  }

  function updateRatio(i: number, value: string) {
    setRatios((prev) => {
      const next = [...prev];
      next[i] = value;
      return next;
    });
  }

  function addCurvePoint() {
    const last = curve[curve.length - 1];
    setCurve([...curve, { rpm: last ? last.rpm + 500 : 1000, nm: Number.NaN }]);
  }

  function updateCurvePoint(i: number, field: 'rpm' | 'nm', value: string) {
    setCurve((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], [field]: value === '' ? ('' as unknown as number) : Number(value) };
      return next;
    });
  }

  async function save() {
    if (!form.name.trim()) {
      setError('Donnez un nom à la voiture.');
      return;
    }
    setSaving(true);
    setError(null);
    const cleanRatios = ratios
      .slice(0, gearCount)
      .map((r) => (r === '' ? null : Number(r)));
    const cleanCurve = curve
      .filter((p) => !Number.isNaN(p.rpm) && !Number.isNaN(p.nm) && p.nm !== null)
      .map((p) => ({ rpm: Number(p.rpm), nm: Number(p.nm) }));

    const payload: Omit<Car, 'id' | 'created_at'> = {
      name: form.name.trim(),
      power_kw: form.power_kw === '' ? null : Number(form.power_kw),
      torque_nm: form.torque_nm === '' ? null : Number(form.torque_nm),
      gears_count: gearCount,
      final_drive: form.final_drive === '' ? null : Number(form.final_drive),
      vmax_kmh: form.vmax_kmh === '' ? null : Number(form.vmax_kmh),
      rpm_at_vmax: form.rpm_at_vmax === '' ? null : Number(form.rpm_at_vmax),
      shift_time_ms: form.shift_time_ms === '' ? null : Number(form.shift_time_ms),
      ratios: cleanRatios as number[],
      torque_curve: cleanCurve,
      wheel_diameter_in: form.wheel_diameter_in === '' ? null : Number(form.wheel_diameter_in),
    };

    const { data, error: err } = car
      ? await supabase.from('cars').update(payload).eq('id', car.id).select().single()
      : await supabase.from('cars').insert(payload).select().single();

    if (err || !data) {
      setError('Erreur lors de la sauvegarde.');
      setSaving(false);
      return;
    }
    onSaved(data as Car);
    setSaving(false);
  }

  const tireCirc = circumferenceFromDiameterIn(Number(form.wheel_diameter_in) || 0);

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <h2 className="font-semibold text-lg">Moteur & voiture</h2>

        <div>
          <label className="block text-sm text-zinc-400 mb-1">Nom de la voiture</label>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Ex: GT-R R35 Pro"
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Puissance max (kW)</label>
            <input
              type="number"
              value={form.power_kw}
              onChange={(e) => setForm({ ...form, power_kw: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Couple max (Nm)</label>
            <input
              type="number"
              value={form.torque_nm}
              onChange={(e) => setForm({ ...form, torque_nm: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm text-zinc-400 mb-1">Diamètre de roue (pouces)</label>
          <input
            type="number"
            step="0.5"
            min="0"
            value={form.wheel_diameter_in}
            onChange={(e) => setForm({ ...form, wheel_diameter_in: e.target.value })}
            placeholder="Ex: 15"
            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
          {tireCirc && (
            <p className="text-xs text-emerald-400 mt-1">
              Circonférence de roue : {tireCirc.toFixed(3)} m ({form.wheel_diameter_in}")
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm text-zinc-400">Courbe de couple (valeurs au mini selon les tours)</label>
            <button
              onClick={addCurvePoint}
              className="text-sm text-orange-400 hover:text-orange-300 flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Point
            </button>
          </div>
          {curve.length === 0 && (
            <p className="text-sm text-zinc-500">Ajoutez des points : tours (tr/min) et couple (Nm).</p>
          )}
          <div className="space-y-2">
            {curve.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="number"
                  value={p.rpm}
                  onChange={(e) => updateCurvePoint(i, 'rpm', e.target.value)}
                  placeholder="tr/min"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <input
                  type="number"
                  value={p.nm}
                  onChange={(e) => updateCurvePoint(i, 'nm', e.target.value)}
                  placeholder="Nm"
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <button
                  onClick={() => setCurve(curve.filter((_, j) => j !== i))}
                  className="p-2 text-zinc-500 hover:text-red-400"
                  aria-label="Supprimer le point"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <h2 className="font-semibold text-lg">Boîte de vitesses</h2>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Rapport final</label>
            <input
              type="number"
              step="0.01"
              value={form.final_drive}
              onChange={(e) => setForm({ ...form, final_drive: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Temps de passage (ms)</label>
            <input
              type="number"
              value={form.shift_time_ms}
              onChange={(e) => setForm({ ...form, shift_time_ms: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-sm text-zinc-400 mb-1">Nombre de rapports</label>
            <select
              value={form.gears_count}
              onChange={(e) => setGearCount(Number(e.target.value))}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              {[4, 5, 6, 7, 8, 9].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm text-zinc-400 mb-2">Rapports ({gearCount} vitesses)</label>
          <div className="grid grid-cols-2 gap-2">
            {ratios.slice(0, gearCount).map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-sm text-zinc-400 w-8">{i + 1}:</span>
                <input
                  type="number"
                  step="0.001"
                  value={r}
                  onChange={(e) => updateRatio(i, e.target.value)}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={save}
            disabled={saving}
            className="flex-1 bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Save className="w-4 h-4" /> {car ? 'Mettre à jour' : 'Créer la voiture'}
          </button>
          {car && (
            <button
              onClick={() => car && onDeleted(car.id)}
              className="px-4 border border-zinc-700 hover:border-red-500 hover:text-red-400 rounded-lg text-sm flex items-center gap-2 transition-colors"
            >
              <Trash2 className="w-4 h-4" /> Supprimer
            </button>
          )}
        </div>

        {error && (
          <p className="text-sm text-red-400 flex items-center gap-1">
            <CircleAlert className="w-4 h-4" /> {error}
          </p>
        )}
      </section>
    </div>
  );
}
