import { useEffect, useRef, useState } from 'react';
import { supabase, type Car, type Run } from './lib/supabase';
import CarConfig from './components/CarConfig';
import RunAnalyzer from './components/RunAnalyzer';
import PerformanceAnalysis from './components/PerformanceAnalysis';
import TheoreticalRun from './components/TheoreticalRun';
import EngineerAnalysis from './components/EngineerAnalysis';
import DemultiplicationCalculator from './components/DemultiplicationCalculator';
import { Gauge, Wrench, LogOut, LockKeyhole, BarChart3, Activity, Calculator, Search, ChevronDown, Plus } from 'lucide-react';

type Tab = 'config' | 'runs' | 'performance' | 'simulation' | 'test' | 'engineer' | 'demultiplication';
const field = "w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500";
export default function App() {
  const [cars,setCars]=useState<Car[]>([]); const [selectedCarId,setSelectedCarId]=useState<string|null>(()=>localStorage.getItem('nitronation-selected-car-id')); const [runs,setRuns]=useState<Run[]>([]);
  const [tab,setTab]=useState<Tab>('config'); const [loading,setLoading]=useState(true); const [session,setSession]=useState<any>(null);
  const [carSearch,setCarSearch]=useState(''); const [classFilter,setClassFilter]=useState('all'); const [carPickerOpen,setCarPickerOpen]=useState(false);
  const [targetVmax,setTargetVmax]=useState(''); const lastClickRefresh=useRef(0); const clickRefreshBusy=useRef(false);
  const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [authMode,setAuthMode]=useState<'login'|'signup'>('login'); const [authMessage,setAuthMessage]=useState('');
  const selectedCar=cars.find(c=>c.id===selectedCarId)??null;
  const testMissing:string[]=[];
  if(selectedCar){
    if(!(Number(selectedCar.mass_kg)>0)) testMissing.push('Masse du véhicule (kg)');
    if(!(Number(selectedCar.wheel_diameter_in)>0)) testMissing.push('Diamètre des roues (pouces)');
    if(!(Number(selectedCar.max_ecu_rpm)>0)) testMissing.push('Régime du rupteur (tr/min)');
    if(!(Number(selectedCar.gears_count)>=2)) testMissing.push('Nombre de rapports');
    if(!(Number(selectedCar.final_drive)>0)) testMissing.push('Rapport final (RF)');
    const activeRatios=(selectedCar.ratios??[]).slice(0,Number(selectedCar.gears_count)||0);
    if(activeRatios.length!==Number(selectedCar.gears_count)||activeRatios.some(v=>!(Number(v)>0))) testMissing.push('Rapports de boîte : une ou plusieurs valeurs manquantes');
    if(selectedCar.shift_time_ms==null || !Number.isFinite(Number(selectedCar.shift_time_ms)) || Number(selectedCar.shift_time_ms)<0) testMissing.push('Temps de coupure au changement de rapport (ms)');
    const maxRpm=Number(selectedCar.max_ecu_rpm);
    if(maxRpm>0){
      const requiredRpms:number[]=[];
      for(let rpm=2000;rpm<=maxRpm;rpm+=1000) requiredRpms.push(rpm);
      if(requiredRpms[requiredRpms.length-1]!==maxRpm) requiredRpms.push(maxRpm);
      const torque=selectedCar.torque_curve??[];
      const power=selectedCar.power_curve??[];
      const missingTorque=requiredRpms.filter(rpm=>!torque.some(p=>Number(p.rpm)===rpm&&Number(p.nm)>0));
      const missingPower=requiredRpms.filter(rpm=>!power.some(p=>Number(p.rpm)===rpm&&Number(p.kw)>0));
      if(missingTorque.length) testMissing.push(`Courbe de couple : valeur(s) Nm manquante(s) à ${missingTorque.join(', ')} tr/min`);
      if(missingPower.length) testMissing.push(`Courbe de puissance : valeur(s) kW manquante(s) à ${missingPower.join(', ')} tr/min`);
    }else{
      if(!(selectedCar.torque_curve??[]).length) testMissing.push('Courbe de couple (Nm)');
      if(!(selectedCar.power_curve??[]).length) testMissing.push('Courbe de puissance (kW)');
    }
  }
  useEffect(()=>{supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false);});const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));return()=>subscription.unsubscribe();},[]);
  async function loadCars(){const {data,error}=await supabase.from('cars').select('*').order('created_at');if(error)throw error;if(data){setCars(data as Car[]);setSelectedCarId(current=>current&&data.some((row:any)=>row.id===current)?current:((data[0] as Car | undefined)?.id??null));} }
  async function loadRuns(){const {data,error}=await supabase.from('runs').select('*').order('created_at');if(error)throw error;if(data)setRuns(data as Run[]);}
  useEffect(()=>{if(session?.user?.id){setLoading(true);Promise.all([loadCars(),loadRuns()]).finally(()=>setLoading(false));}},[session?.user?.id]);
  // Actualise les données en arrière-plan à la suite d'un clic, sans réinitialiser
  // la voiture sélectionnée ni le formulaire en cours de saisie.
  useEffect(()=>{
    if(!session?.user?.id) return;
    const refreshOnClick=async()=>{
      const now=Date.now();
      if(clickRefreshBusy.current || now-lastClickRefresh.current<3000) return;
      lastClickRefresh.current=now;
      clickRefreshBusy.current=true;
      try {
        const [carsResult,runsResult]=await Promise.all([
          supabase.from('cars').select('*').order('created_at'),
          supabase.from('runs').select('*').order('created_at')
        ]);
        if(!carsResult.error && carsResult.data) setCars(carsResult.data as Car[]);
        if(!runsResult.error && runsResult.data) setRuns(runsResult.data as Run[]);
      } finally {
        clickRefreshBusy.current=false;
      }
    };
    document.addEventListener('click',refreshOnClick);
    return()=>document.removeEventListener('click',refreshOnClick);
  },[session?.user?.id]);
  useEffect(()=>{if(selectedCarId)localStorage.setItem('nitronation-selected-car-id',selectedCarId);else localStorage.removeItem('nitronation-selected-car-id');},[selectedCarId]);
  useEffect(()=>{setTargetVmax(selectedCarId ? (localStorage.getItem(`nitronation-target-vmax-${selectedCarId}`) ?? '') : '');},[selectedCarId]);
  function handleTargetVmaxChange(value:string){setTargetVmax(value);if(selectedCarId){if(value.trim())localStorage.setItem(`nitronation-target-vmax-${selectedCarId}`,value);else localStorage.removeItem(`nitronation-target-vmax-${selectedCarId}`);}}
  async function authenticate(){setAuthMessage('');if(!email.trim()||!password){setAuthMessage('Renseigne ton e-mail et ton mot de passe.');return;}const result=authMode==='signup'?await supabase.auth.signUp({email:email.trim(),password}):await supabase.auth.signInWithPassword({email:email.trim(),password});if(result.error)setAuthMessage(result.error.message);else if(authMode==='signup'&&!result.data.session)setAuthMessage('Compte créé. Vérifie ton e-mail pour confirmer ton inscription.');}
  function handleCarSaved(car:Car){setCars(prev=>{const i=prev.findIndex(c=>c.id===car.id);if(i<0)return [...prev,car];const next=[...prev];next[i]=car;return next;});setSelectedCarId(car.id);}
  async function handleCarDeleted(id:string){const {error}=await supabase.from('cars').delete().eq('id',id);if(error)throw error;const remaining=cars.filter(c=>c.id!==id);setCars(remaining);if(selectedCarId===id)setSelectedCarId(remaining[0]?.id??null);}
  if(loading)return <div className="min-h-screen bg-zinc-950 text-zinc-400 grid place-items-center">Chargement…</div>;
  if(!session)return <div className="min-h-screen bg-zinc-950 text-zinc-100 grid place-items-center p-4"><section className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl p-7 space-y-5"><div className="flex items-center gap-3"><div className="w-11 h-11 rounded-xl bg-orange-500 grid place-items-center"><LockKeyhole className="text-zinc-950"/></div><div><h1 className="text-xl font-bold">NitroNation</h1><p className="text-xs text-zinc-400">Connexion sécurisée</p></div></div><div className="flex bg-zinc-800 rounded-lg p-1"><button onClick={()=>setAuthMode('login')} className={`flex-1 rounded-md py-2 text-sm ${authMode==='login'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}>Connexion</button><button onClick={()=>setAuthMode('signup')} className={`flex-1 rounded-md py-2 text-sm ${authMode==='signup'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}>Créer un compte</button></div><label className="block text-sm text-zinc-400">Adresse e-mail<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className={field}/></label><label className="block text-sm text-zinc-400">Mot de passe<input type="password" autoComplete={authMode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)} className={field}/></label><button onClick={authenticate} className="w-full bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold rounded-lg py-2.5">{authMode==='login'?'Se connecter':'Créer mon compte'}</button>{authMessage&&<p className="text-sm text-amber-400">{authMessage}</p>}<p className="text-xs text-zinc-500">L’accès est protégé par Supabase Auth et les données sont isolées par compte.</p></section></div>;
  return <div className="min-h-screen bg-zinc-950 text-zinc-100"><header className="nitro-header border-b border-zinc-800 backdrop-blur sticky top-0 z-20"><div className="nitro-header-inner max-w-[1600px] mx-auto px-4 py-3.5 flex items-center justify-between gap-5"><div className="flex items-center gap-3"><div className="nitro-brand-mark w-11 h-11 rounded-xl bg-orange-500 flex items-center justify-center"><Gauge className="w-6 h-6 text-zinc-950"/></div><div><h1 className="text-lg font-bold leading-tight">NitroNation</h1><p className="text-xs text-zinc-400">Calculateur de transmission · 1 mile</p></div></div><div className="flex items-center gap-3"><nav className="nitro-tabs flex gap-1 bg-zinc-800/90 border border-zinc-700/70 rounded-xl p-1"><button onClick={()=>setTab('config')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='config'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Wrench className="w-4 h-4"/> Voitures</button><button onClick={()=>setTab('runs')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='runs'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Gauge className="w-4 h-4"/> Runs</button><button onClick={()=>setTab('performance')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='performance'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><BarChart3 className="w-4 h-4"/> Analyse des performances</button><button onClick={()=>setTab('simulation')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='simulation'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Activity className="w-4 h-4"/> Simulation du mile</button><button onClick={()=>setTab('test')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='test'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Activity className="w-4 h-4"/> Test</button><button onClick={()=>setTab('engineer')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='engineer'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Activity className="w-4 h-4"/> Analyse de l’ingénieur</button><button onClick={()=>setTab('demultiplication')} className={`px-3 py-2 rounded-md text-sm flex items-center gap-2 ${tab==='demultiplication'?'bg-orange-500 text-zinc-950':'text-zinc-300'}`}><Calculator className="w-4 h-4"/> Démultiplication</button></nav><button onClick={()=>supabase.auth.signOut()} title="Déconnexion" className="p-2 text-zinc-400 hover:text-white"><LogOut className="w-4 h-4"/></button></div></div></header>
  <main className="nitro-main max-w-[1600px] mx-auto px-4 py-7"><div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-5 items-start"><aside className="nitro-sidebar rounded-xl border border-zinc-800 p-4 space-y-4 lg:sticky lg:top-28">
    <div className="min-w-0 space-y-2"><p className="text-xs uppercase tracking-wide text-zinc-500">Voiture sélectionnée</p><p className="font-semibold text-sm leading-snug break-words">{selectedCar ? selectedCar.name : 'Nouvelle voiture'}</p>{selectedCar?.class_code && <p className="text-xs text-zinc-400">{selectedCar.category==='course'?'Course':selectedCar.category==='fun'?'Fun':'Série'} · Classe {selectedCar.class_code}</p>}<p className="text-xs text-zinc-500">{cars.length} voiture(s) enregistrée(s)</p></div>
    <div className="flex flex-col gap-2"><button type="button" onClick={()=>setCarPickerOpen(v=>!v)} className="w-full min-w-0 flex items-center justify-between gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-left text-xs leading-snug hover:border-orange-500"><span className="min-w-0 flex items-center gap-2"><Search className="w-4 h-4 shrink-0 text-zinc-400"/> <span>Rechercher / changer</span></span><ChevronDown className={carPickerOpen ? "w-4 h-4 shrink-0 rotate-180" : "w-4 h-4 shrink-0"}/></button><button type="button" onClick={()=>{setSelectedCarId(null);setCarPickerOpen(false);setCarSearch('');setClassFilter('all');}} className="w-full rounded-lg bg-orange-500 px-3 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-orange-400 flex items-center justify-center gap-2"><Plus className="w-4 h-4 shrink-0"/> Nouvelle voiture</button></div>
    {carPickerOpen && <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3"><div className="grid grid-cols-1 gap-2"><label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500"/><input autoFocus value={carSearch} onChange={e=>setCarSearch(e.target.value)} placeholder="Nom de la voiture…" className={field + " pl-9"}/></label><label className="text-xs text-zinc-500">Filtrer par classe<select value={classFilter} onChange={e=>setClassFilter(e.target.value)} className={field}><option value="all">Toutes les classes</option>{['D','C','B','B1','A','A1','S','S1','F'].map(c=><option key={c} value={c}>Classe {c}</option>)}</select></label></div>{(() => { const matches=cars.filter(c=>(!carSearch.trim()||c.name.toLocaleLowerCase('fr').includes(carSearch.trim().toLocaleLowerCase('fr')))&&(classFilter==='all'||c.class_code===classFilter)).sort((a,b)=>a.name.localeCompare(b.name,'fr')); return <><p className="text-xs text-zinc-500">{matches.length} résultat(s) · affichage des 12 premiers</p><div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto">{matches.slice(0,12).map(c=><button type="button" key={c.id} onClick={()=>{setSelectedCarId(c.id);setCarPickerOpen(false);setCarSearch('');}} className={selectedCarId===c.id ? "rounded-lg border border-orange-500 bg-orange-500/10 px-3 py-2 text-left text-sm" : "rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 px-3 py-2 text-left text-sm"}><span className="block font-medium truncate">{c.name}</span><span className="text-xs text-zinc-500">{c.category==='course'?'Course':c.category==='fun'?'Fun':'Série'} · Classe {c.class_code||'—'}</span></button>)}</div>{matches.length===0&&<p className="py-4 text-center text-sm text-zinc-500">Aucune voiture ne correspond à cette recherche.</p>}</>; })()}</div>}
  </aside><div className="min-w-0">{tab==='config'&&<CarConfig car={selectedCar} bestMileTime={selectedCar ? runs.filter(run => run.car_id === selectedCar.id && run.final_time_s != null && Number.isFinite(Number(run.final_time_s))).reduce<number | null>((best, run) => best == null || Number(run.final_time_s) < best ? Number(run.final_time_s) : best, null) : null} onSaved={handleCarSaved} onDeleted={handleCarDeleted}/ >}{tab==='runs'&&<RunAnalyzer car={selectedCar} runs={runs} onRunsChanged={loadRuns} onCarUpdated={handleCarSaved}/ >}{tab==='performance'&&<PerformanceAnalysis car={selectedCar} runs={runs}/ >}{tab==='simulation'&&<TheoreticalRun car={selectedCar} runs={runs}/ >}{tab==='test'&&<section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-4"><div><h2 className="text-lg font-semibold">État des données</h2><p className="mt-1 text-sm text-zinc-400">{selectedCar?selectedCar.name:'Aucune voiture sélectionnée'}</p></div>{!selectedCar?<div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300">Sélectionne une voiture pour vérifier les données nécessaires au test.</div>:testMissing.length===0?<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4"><p className="font-semibold text-emerald-400">✓ Données complètes</p><p className="mt-1 text-sm text-zinc-300">Toutes les données nécessaires au démarrage du simulateur sont renseignées.</p></div>:<div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 space-y-3"><p className="font-semibold text-amber-300">⚠ Données manquantes ({testMissing.length})</p><ul className="list-disc pl-5 space-y-1 text-sm text-zinc-300">{testMissing.map((item,index)=><li key={index}>{item}</li>)}</ul></div>}</section>}{tab==='engineer'&&<EngineerAnalysis car={selectedCar} runs={runs} targetVmax={targetVmax} onCarUpdated={handleCarSaved} onGoToRuns={()=>setTab('runs')}/ >}{tab==='demultiplication'&&<DemultiplicationCalculator car={selectedCar} onCarUpdated={handleCarSaved} targetVmax={targetVmax} onTargetVmaxChange={handleTargetVmaxChange}/ >}</div></div></main></div>;
}