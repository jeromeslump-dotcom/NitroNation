import { useEffect, useState } from 'react';
import { supabase, type Car, type Run } from './lib/supabase';
import CarConfig from './components/CarConfig';
import RunAnalyzer from './components/RunAnalyzer';
import { Gauge, Wrench } from 'lucide-react';

type Tab = 'config' | 'analysis';

export default function App() {
  const [cars, setCars] = useState<Car[]>([]);
  const [selectedCarId, setSelectedCarId] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [tab, setTab] = useState<Tab>('config');
  const [loading, setLoading] = useState(true);

  const selectedCar = cars.find((c) => c.id === selectedCarId) ?? null;

  async function loadCars() {
    const { data, error } = await supabase.from('cars').select('*').order('created_at');
    if (!error && data) {
      setCars(data as Car[]);
      if (!selectedCarId && data.length > 0) setSelectedCarId((data[0] as Car).id);
    }
    setLoading(false);
  }

  async function loadRuns() {
    const { data, error } = await supabase.from('runs').select('*').order('created_at');
    if (!error && data) setRuns(data as Run[]);
  }

  useEffect(() => {
    loadCars();
    loadRuns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCarSaved(car: Car) {
    setCars((prev) => {
      const idx = prev.findIndex((c) => c.id === car.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = car;
        return next;
      }
      return [...prev, car];
    });
    setSelectedCarId(car.id);
  }

  async function handleCarDeleted(id: string) {
    await supabase.from('cars').delete().eq('id', id);
    setCars((prev) => prev.filter((c) => c.id !== id));
    if (selectedCarId === id) setSelectedCarId(cars.find((c) => c.id !== id)?.id ?? null);
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-900/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-orange-500 flex items-center justify-center">
              <Gauge className="w-6 h-6 text-zinc-950" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">Tuning Boîte de Vitesse</h1>
              <p className="text-xs text-zinc-400">Assistant de réglages et d'analyse pour vos runs</p>
            </div>
          </div>
          <nav className="flex gap-1 bg-zinc-800 rounded-lg p-1">
            <button
              onClick={() => setTab('config')}
              className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition-colors ${
                tab === 'config' ? 'bg-orange-500 text-zinc-950' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Wrench className="w-4 h-4" /> Réglages
            </button>
            <button
              onClick={() => setTab('analysis')}
              className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition-colors ${
                tab === 'analysis' ? 'bg-orange-500 text-zinc-950' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Gauge className="w-4 h-4" /> Analyse runs
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        {loading ? (
          <p className="text-zinc-400">Chargement…</p>
        ) : (
          <>
            <div className="mb-6">
              <label className="block text-sm text-zinc-400 mb-1">Voiture</label>
              <select
                value={selectedCarId ?? ''}
                onChange={(e) => setSelectedCarId(e.target.value || null)}
                className="bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm min-w-56 focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                <option value="">— Nouvelle voiture —</option>
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {tab === 'config' && (
              <CarConfig
                car={selectedCar}
                onSaved={handleCarSaved}
                onDeleted={handleCarDeleted}
              />
            )}

            {tab === 'analysis' && (
              <RunAnalyzer car={selectedCar} runs={runs} onRunsChanged={loadRuns} onCarUpdated={handleCarSaved} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
