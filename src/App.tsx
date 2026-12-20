import { useMemo, useState } from 'react'
import { estimatePostShiftRpm, optimizeSetup, type Feedback, type Setup } from './lib/optimizer'

const initialEngine = { torqueLowRpm: 2000, torqueLow: 1000, maxTorque: 2000, torqueStart: 4500, torqueEnd: 6000, torqueHighRpm: 6900, torqueHigh: 1750, powerLow: 250, maxPower: 1300, powerStart: 6000, powerEnd: 6000, powerHighRpm: 6900, powerHigh: 1200, shiftCutMs: 259 }
const initialSetup: Setup = { gears: [3.10, 2.25, 1.72, 1.38, 1.16, 1.00], finalDrive: 3.20, limiter: 7600 }
const number = (v: string, fallback: number) => { const parsed = Number(v.trim().replace(',', '.')); return Number.isFinite(parsed) ? parsed : fallback }
type PassageMeasure = { time: string; speed: string; rpm: string }
type RunTest = { id: number; date: string; setup: Setup; engine: typeof initialEngine; shiftCutMs: number; startRpm: string; passages: PassageMeasure[]; arrival: PassageMeasure; arrivalGear: number }

function App() {
  const [engine, setEngine] = useState(initialEngine)
  const [setup, setSetup] = useState<Setup>(initialSetup)
  const [gearInputs, setGearInputs] = useState<string[]>(initialSetup.gears.map(g => g.toFixed(3)))
  const [finalDriveInput, setFinalDriveInput] = useState(String(initialSetup.finalDrive))
  const [feedback, setFeedback] = useState<Feedback>('unknown')
  const [arrivalGear, setArrivalGear] = useState(6)
  const [startRpm, setStartRpm] = useState('')
  const [arrival, setArrival] = useState<PassageMeasure>({ time: '', speed: '', rpm: '' })
  const [passages, setPassages] = useState<PassageMeasure[]>(initialSetup.gears.slice(0, -1).map(() => ({ time: '', speed: '', rpm: '' })))
  const [tests, setTests] = useState<RunTest[]>([])
  const [optimized, setOptimized] = useState<ReturnType<typeof optimizeSetup> | null>(null)
  const [optimizationError, setOptimizationError] = useState<string | null>(null)
  const fullEngine = { ...engine, limiter: setup.limiter }
  const ratioRows = useMemo(() => setup.gears.map((ratio, i) => ({
    gear: i + 1, ratio, nextRpm: i < setup.gears.length - 1 ? estimatePostShiftRpm(setup.limiter - 100, ratio, setup.gears[i + 1]) : null,
  })), [setup])
  const updateGearCount = (count: number) => {
    setSetup(s => {
      const gears = count > s.gears.length ? [...s.gears, ...Array.from({ length: count - s.gears.length }, (_, i) => Number((0.92 - i * 0.06).toFixed(3)))] : s.gears.slice(0, count)
      setGearInputs(gears.map(g => g.toFixed(3)))
      return { ...s, gears }
    })
    setPassages(rows => Array.from({ length: count - 1 }, (_, i) => rows[i] ?? { time: '', speed: '', rpm: '' }))
  }
  const commitGearInput = (index: number) => {
    const parsed = number(gearInputs[index] ?? '', NaN)
    if (!Number.isFinite(parsed) || parsed < 0.4 || parsed > 5) {
      setGearInputs(values => values.map((value, i) => i === index ? setup.gears[i].toFixed(3) : value))
      return
    }
    setSetup(s => ({ ...s, gears: s.gears.map((ratio, i) => i === index ? parsed : ratio) }))
    setGearInputs(values => values.map((value, i) => i === index ? parsed.toFixed(3) : value))
  }
  const updatePassage = (index: number, field: keyof PassageMeasure, value: string) => setPassages(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row))
  const addRunTest = () => {
    const mileTime = number(arrival.time, 0)
    if (mileTime <= 0) { setOptimizationError('Saisissez le temps cumulé à l’arrivée au mile pour que le calculateur puisse comparer les essais.'); return }
    const test: RunTest = { id: Date.now(), date: new Date().toLocaleTimeString('fr-FR'), setup: { gears: [...setup.gears], finalDrive: setup.finalDrive, limiter: setup.limiter }, engine: { ...engine }, shiftCutMs: engine.shiftCutMs, startRpm, passages: passages.map(row => ({ ...row })), arrival: { ...arrival }, arrivalGear }
    const nextTests = [...tests, test]
    setTests(nextTests)
    setOptimizationError(null)
    try {
      setOptimized(optimizeSetup(setup, fullEngine, feedback, arrivalGear, number(arrival.rpm, 0), mileTime, nextTests))
    } catch (error) {
      setOptimized(null)
      setOptimizationError(error instanceof Error ? error.message : 'Impossible de calculer une proposition cohérente.')
    }
  }
  const removeRunTest = (id: number) => setTests(items => items.filter(test => test.id !== id))
  const bestTest = tests.filter(test => number(test.arrival.time, 0) > 0).sort((a, b) => number(a.arrival.time, Infinity) - number(b.arrival.time, Infinity))[0]
  const currentSetupMatchesBest = bestTest && bestTest.setup.gears.length === setup.gears.length && bestTest.setup.gears.every((ratio, i) => Math.abs(ratio - setup.gears[i]) < 0.0005) && Math.abs(bestTest.setup.finalDrive - setup.finalDrive) < 0.0005 && bestTest.setup.limiter === setup.limiter
  const updateGear = (index: number, value: number) => setSetup(s => ({ ...s, gears: s.gears.map((g, i) => i === index ? value : g) }))
  const runOptimization = () => {
    setOptimized(null)
    setOptimizationError(null)
    try {
      setOptimized(optimizeSetup(setup, fullEngine, feedback, arrivalGear, number(arrival.rpm, 0), number(arrival.time, 0), tests))
    } catch (error) {
      setOptimizationError(error instanceof Error ? error.message : 'Impossible de calculer une proposition cohérente.')
    }
  }
  const applyOptimized = () => {
    if (!optimized) return
    setSetup({ gears: optimized.gears, finalDrive: optimized.finalDrive, limiter: optimized.limiter })
    setGearInputs(optimized.gears.map(g => g.toFixed(3)))
    setFinalDriveInput(String(optimized.finalDrive))
    setOptimized(null)
  }

  return <main className="shell">
    <header className="topbar"><div className="brand"><span className="brand-mark">N</span><div><strong>NITRONATION</strong><small>GEARBOX LAB · 1 MILE</small></div></div><span className="badge">CALCULATEUR BÊTA</span></header>
    <section className="hero"><div className="eyebrow">RÉGLAGE DE TRANSMISSION</div><h1>Trouvez le bon <em>étagement.</em></h1><p>Renseignez votre moteur et votre boîte actuelle. Le calculateur propose une base à tester sur la piste.</p></section>

    <div className="layout">
      <section className="panel">
        <div className="section-title"><span className="step">01</span><div><h2>Caractéristiques moteur</h2><p>Valeurs relevées dans le jeu</p></div></div>
        <div className="engine-groups">
          <div className="engine-group torque-group">
            <div className="engine-group-title"><span className="engine-color-dot"></span><div><h3>COURBE DE COUPLE <b>Nm</b></h3><p>Valeurs de couple moteur — orange</p></div></div>
            <div className="curve-guide torque-guide" role="img" aria-label="Courbe de couple avec les repères 1 point bas, 2 couple maximal, 3 début et fin du plateau, 4 point haut">
              <div className="curve-guide-heading">REPÈRES À RELEVER SUR LA COURBE</div>
              <svg viewBox="0 0 520 190" aria-hidden="true">
                <path className="curve-axis" d="M38 12 V158 H500"/>
                <path className="torque-curve" d="M42 139 C85 128 115 83 180 48 L330 48 C375 48 405 85 485 111"/>
                <path className="curve-plateau" d="M180 48 H330"/>
                <circle className="curve-point" cx="42" cy="139" r="5"/><circle className="curve-point" cx="180" cy="48" r="5"/>
                <circle className="curve-point" cx="330" cy="48" r="5"/><circle className="curve-point" cx="485" cy="111" r="5"/>
                <g className="curve-number"><circle cx="55" cy="118" r="12"/><text x="55" y="122">1</text></g>
                <g className="curve-number"><circle cx="180" cy="23" r="12"/><text x="180" y="27">2</text></g>
                <g className="curve-number"><circle cx="255" cy="23" r="12"/><text x="255" y="27">3</text></g>
                <g className="curve-number"><circle cx="470" cy="82" r="12"/><text x="470" y="86">4</text></g>
                <text className="curve-axis-label" x="42" y="178">Régime moteur (tr/min)</text><text className="curve-axis-label" transform="translate(13 112) rotate(-90)">Couple (Nm)</text>
              </svg>
              <div className="curve-legend"><span><b>1</b> Point bas</span><span><b>2</b> Couple maximal</span><span><b>3</b> Début et fin du plateau</span><span><b>4</b> Point haut</span></div>
            </div>
            <div className="torque-point-rows">
              <div className="torque-point-row">
                <label className="unit-nm"><span className="field-name"><b>1</b> Couple au point bas</span><span>Nm</span><input type="number" min="1" value={engine.torqueLow} step="any" onChange={e => setEngine({ ...engine, torqueLow: number(e.target.value, 1) })}/></label>
                <label><span className="field-name"><b>1</b> Régime du point bas</span><span>tr/min</span><input type="number" min="500" step="100" value={engine.torqueLowRpm} onChange={e => setEngine({ ...engine, torqueLowRpm: number(e.target.value, 500) })}/></label>
              </div>
              <div className="torque-point-row">
                <label className="unit-nm"><span className="field-name"><b>2</b> Couple maximal</span><span>Nm</span><input type="number" min="1" value={engine.maxTorque} step="any" onChange={e => setEngine({ ...engine, maxTorque: number(e.target.value, 1) })}/></label>
              </div>
              <div className="torque-point-row">
                <label><span className="field-name"><b>3</b> Début du plateau</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.torqueStart} onChange={e => setEngine({ ...engine, torqueStart: number(e.target.value, 1000) })}/></label>
                <label><span className="field-name"><b>3</b> Fin du plateau</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.torqueEnd} onChange={e => setEngine({ ...engine, torqueEnd: number(e.target.value, 1000) })}/></label>
              </div>
              <div className="torque-point-row">
                <label><span className="field-name"><b>4</b> Régime du point haut</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.torqueHighRpm} onChange={e => setEngine({ ...engine, torqueHighRpm: number(e.target.value, 1000) })}/></label>
                <label className="unit-nm"><span className="field-name"><b>4</b> Couple après la chute</span><span>Nm</span><input type="number" min="1" value={engine.torqueHigh} step="any" onChange={e => setEngine({ ...engine, torqueHigh: number(e.target.value, 1) })}/></label>
              </div>
            </div>
          </div>
          <div className="engine-group power-group">
            <div className="engine-group-title"><span className="engine-color-dot"></span><div><h3>COURBE DE PUISSANCE <b>kW</b></h3><p>Valeurs de puissance moteur — vert</p></div></div>
            <div className="curve-guide power-guide" role="img" aria-label="Courbe de puissance avec les repères 1 point bas, 2 puissance maximale, 3 début et fin du plateau, 4 point haut">
              <div className="curve-guide-heading">REPÈRES À RELEVER SUR LA COURBE</div>
              <svg viewBox="0 0 520 190" aria-hidden="true">
                <path className="curve-axis" d="M38 12 V158 H500"/>
                <path className="power-curve" d="M42 139 C100 128 145 82 225 48 H350 C395 52 425 91 485 111"/>
                <circle className="power-point" cx="42" cy="139" r="5"/><circle className="power-point" cx="225" cy="48" r="5"/><circle className="power-point" cx="350" cy="48" r="5"/>
                <circle className="power-point" cx="485" cy="111" r="5"/>
                <g className="power-number"><circle cx="55" cy="118" r="12"/><text x="55" y="122">1</text></g>
                <g className="power-number"><circle cx="225" cy="23" r="12"/><text x="225" y="27">2</text></g>
                <g className="power-number"><circle cx="285" cy="23" r="12"/><text x="285" y="27">3</text></g>
                <g className="power-number"><circle cx="470" cy="82" r="12"/><text x="470" y="86">4</text></g>
                <text className="curve-axis-label" x="42" y="178">Régime moteur (tr/min)</text><text className="curve-axis-label" transform="translate(13 112) rotate(-90)">Puissance (kW)</text>
              </svg>
              <div className="curve-legend power-legend"><span><b>1</b> Point bas</span><span><b>2</b> Puissance maximale</span><span><b>3</b> Début et fin du plateau</span><span><b>4</b> Point haut</span></div>
            </div>
            <div className="torque-point-rows power-point-rows">
              <div className="torque-point-row power-point-row">
                <label className="unit-kw"><span className="field-name"><b>1</b> Puissance au point bas</span><span>kW</span><input type="number" min="1" value={engine.powerLow} step="any" onChange={e => setEngine({ ...engine, powerLow: number(e.target.value, 1) })}/></label>
                <label><span className="field-name"><b>1</b> Régime du point bas</span><span>tr/min</span><input type="number" min="500" step="100" value={engine.torqueLowRpm} onChange={e => setEngine({ ...engine, torqueLowRpm: number(e.target.value, 500) })}/></label>
              </div>
              <div className="torque-point-row power-point-row">
                <label className="unit-kw"><span className="field-name"><b>2</b> Puissance maximale</span><span>kW</span><input type="number" min="1" value={engine.maxPower} step="any" onChange={e => setEngine({ ...engine, maxPower: number(e.target.value, 1) })}/></label>
              </div>
              <div className="torque-point-row power-point-row">
                <label><span className="field-name"><b>3</b> Début du plateau</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.powerStart} onChange={e => setEngine({ ...engine, powerStart: number(e.target.value, 1000) })}/></label>
                <label><span className="field-name"><b>3</b> Fin du plateau</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.powerEnd} onChange={e => setEngine({ ...engine, powerEnd: number(e.target.value, 1000) })}/></label>
              </div>
              <div className="torque-point-row power-point-row">
                <label><span className="field-name"><b>4</b> Régime du point haut</span><span>tr/min</span><input type="number" min="1000" step="100" value={engine.powerHighRpm} onChange={e => setEngine({ ...engine, powerHighRpm: number(e.target.value, 1000) })}/></label>
                <label className="unit-kw"><span className="field-name"><b>4</b> Puissance après la chute</span><span>kW</span><input type="number" min="1" value={engine.powerHigh} step="any" onChange={e => setEngine({ ...engine, powerHigh: number(e.target.value, 1) })}/></label>
              </div>
            </div>
          </div>
          <div className="engine-group shift-group">
            <div className="engine-group-title"><span className="engine-color-dot"></span><div><h3>TRANSMISSION</h3><p>Temps de coupure propre à cette voiture</p></div></div>
            <div className="field-grid compact">
              <label className="wide">Coupure au changement <span>millisecondes (ms)</span><input type="number" min="50" max="600" step="0.1" value={engine.shiftCutMs} onChange={e => setEngine({ ...engine, shiftCutMs: number(e.target.value, 259) })}/></label>
            </div>
          </div>
        </div>
        <p className="hint">Courbes interpolées entre les points saisis. La coupure de changement est une caractéristique fixe de la voiture. Les premiers réglages sont calculés dès le premier retour de course. Les essais suivants servent à calibrer les propositions.</p>
      </section>

      <section className="panel">
        <div className="section-title"><span className="step">02</span><div><h2>Transmission actuelle</h2><p>Modifiez chaque rapport indépendamment</p></div></div>
        <div className="field-grid compact">
          <label>Nombre de rapports<select value={setup.gears.length} onChange={e => updateGearCount(Number(e.target.value))}>{[4,5,6,7,8,9].map(n => <option key={n}>{n}</option>)}</select></label>
          <label>Rapport final <span>RF</span><input type="text" inputMode="decimal" value={finalDriveInput} onChange={e => setFinalDriveInput(e.target.value)} onBlur={() => { const parsed = Number(finalDriveInput.trim().replace(',', '.')); if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 5) { setSetup(s => ({ ...s, finalDrive: parsed })); setFinalDriveInput(String(parsed)) } else { setFinalDriveInput(String(setup.finalDrive)) } }}/></label>
          <label className="wide">Rupteur actuel <span>tr/min</span><input type="number" min="6800" max="8160" step="10" value={setup.limiter} onChange={e => setSetup({ ...setup, limiter: number(e.target.value, 6800) })}/></label>
        </div>
        <div className="gear-list">{setup.gears.map((g, i) => <label className="gear-row" key={i}><span className="gear-number">{i + 1}</span><span className="gear-label">Rapport {i + 1}</span><input aria-label={`Rapport ${i + 1}`} type="text" inputMode="decimal" min="0.4" max="5" value={gearInputs[i] ?? g.toFixed(3)} onChange={e => setGearInputs(values => values.map((value, index) => index === i ? e.target.value : value))} onBlur={() => commitGearInput(i)}/><small>{i === 0 ? 'DÉPART' : i === setup.gears.length - 1 ? 'FINAL' : 'RAPPORT'}</small></label>)}</div>
      </section>

      <section className="panel">
        <div className="section-title"><span className="step">03</span><div><h2>Retour de course</h2><p>Temps, vitesse et régime à chaque passage et à l’arrivée</p></div></div>
        <div className="field-grid compact">
          <label>Régime au départ <span>tr/min</span><input type="number" min="0" step="10" value={startRpm} onChange={e => setStartRpm(e.target.value)}/></label>
          <label>Dernier rapport engagé<select value={arrivalGear} onChange={e => setArrivalGear(Number(e.target.value))}>{setup.gears.map((_, i) => <option key={i} value={i + 1}>{i + 1}{i === setup.gears.length - 1 ? ' — dernier' : ''}</option>)}</select></label>
        </div>
        <div className="passage-entry">
          <div className="subheading"><h3>Mesures à chaque passage</h3><p>Recopie les temps cumulés, la vitesse et le régime affichés après la course.</p></div>
          {setup.gears.slice(0, -1).map((_, i) => <div className="passage-row" key={i}>
            <strong>{i + 1} → {i + 2}</strong>
            <label>Temps cumulé (s)<input type="text" inputMode="decimal" placeholder="2.82" value={passages[i]?.time ?? ''} onChange={e => updatePassage(i, 'time', e.target.value)}/></label>
            <label>Vitesse (km/h)<input type="text" inputMode="decimal" placeholder="71.7" value={passages[i]?.speed ?? ''} onChange={e => updatePassage(i, 'speed', e.target.value)}/></label>
            <label>Régime (tr/min)<input type="number" min="0" step="10" placeholder="6184" value={passages[i]?.rpm ?? ''} onChange={e => updatePassage(i, 'rpm', e.target.value)}/></label>
          </div>)}
          <div className="passage-row arrival-row"><strong>🏁 Mile</strong><label>Temps cumulé (s)<input type="text" inputMode="decimal" placeholder="Ex. 24.85" value={arrival.time} onChange={e => setArrival(row => ({ ...row, time: e.target.value }))}/></label><label>Vitesse (km/h)<input type="text" inputMode="decimal" placeholder="Vitesse" value={arrival.speed} onChange={e => setArrival(row => ({ ...row, speed: e.target.value }))}/></label><label>Régime (tr/min)<input type="number" min="0" step="10" placeholder="Régime" value={arrival.rpm} onChange={e => setArrival(row => ({ ...row, rpm: e.target.value }))}/></label></div>
          <button className="secondary save-test" onClick={addRunTest}>＋ Enregistrer l’essai et calculer une amélioration</button>
        </div>
        {tests.length > 0 && <div className="test-history">
          <div className="subheading"><h3>Historique temporaire ({tests.length} essai{tests.length > 1 ? 's' : ''})</h3><p>Conservé uniquement tant que cette page reste ouverte.</p></div>
          {tests.map((test, index) => <article className="test-card" key={test.id}>
            <div className="test-card-head"><strong>Essai {index + 1}</strong><span>{test.date}</span><button className="remove-test" onClick={() => removeRunTest(test.id)} aria-label={`Supprimer l'essai ${index + 1}`}>×</button></div>
            <div className="test-summary"><span>RF <b>{test.setup.finalDrive.toFixed(3)}</b></span><span>ECU <b>{test.setup.limiter}</b></span><span>Coupure <b>{test.shiftCutMs} ms</b></span><span>Mile <b>{test.arrival.time ? `${test.arrival.time} s` : '—'}</b></span></div>
            <p className="test-ratios">Rapports : {test.setup.gears.map(r => r.toFixed(3)).join(' · ')}</p><p className="test-ratios">Arrivée au mile : {test.arrival.time || '—'} s · {test.arrival.speed || '—'} km/h · {test.arrival.rpm || '—'} tr/min</p><p className="test-ratios">Moteur : couple max {test.engine.maxTorque} Nm · puissance max {test.engine.maxPower} kW · point haut {test.engine.torqueHighRpm} tr/min · coupure {test.engine.shiftCutMs} ms · départ {test.startRpm || '—'} tr/min</p>
            <div className="test-passages">{test.passages.map((row, i) => row.time || row.speed || row.rpm ? <span key={i}>{i + 1}→{i + 2} : {row.time || '—'} s · {row.speed || '—'} km/h · {row.rpm || '—'} tr/min</span> : null)}</div>
          </article>)}
          {bestTest && <div className="empirical-result"><h3>Meilleur essai enregistré</h3><p><strong>{bestTest.arrival.time} s</strong> au mile — {bestTest.date}</p><p>RF {bestTest.setup.finalDrive.toFixed(3)} · ECU {bestTest.setup.limiter} · {bestTest.setup.gears.length} rapports.</p></div>}
          <button className="secondary clear-tests" onClick={() => setTests([])}>Effacer tous les essais</button>
        </div>}
        <div className="feedback"><h3>Comportement en première</h3><p>Comment se passe le départ ?</p><div className="choices">
          <button className={feedback === 'spin' ? 'selected' : ''} onClick={() => setFeedback('spin')}><b>↗</b> Patine</button>
          <button className={feedback === 'good' ? 'selected' : ''} onClick={() => setFeedback('good')}><b>✓</b> Bien</button>
          <button className={feedback === 'drop' ? 'selected' : ''} onClick={() => setFeedback('drop')}><b>↘</b> Grosse chute de régime</button>
        </div></div>
      </section>

      <section className="panel"><div className="section-title"><span className="step">04</span><div><h2>Objectifs de l’optimiseur</h2><p>Le meilleur compromis pour le temps sur 1 mile</p></div></div><div className="hint"><p>L’optimiseur devra arbitrer entre trois éléments :</p><ul><li>Changer au bon moment pour conserver une bonne accélération.</li><li>Rester plus longtemps sur un rapport lorsque le gain d’accélération ne compense pas la coupure du changement de vitesse.</li><li>Éviter les régimes qui provoquent une casse moteur, en tenant compte des cycles de rupteur supportés.</li></ul><p>Le temps de coupure est propre à chaque voiture : par exemple 87,2 ms sur la Chiron et 350 ms sur la Clio. Les observations de casse à 6 900, 7 000, 7 100 et 7 200 tr/min serviront de première base au modèle de protection moteur.</p></div></section>

      <section className="action-panel"><div><strong>Prêt à comparer ?</strong><p>Enregistrez le temps au mile : une proposition est calculée dès le premier essai.</p></div><button className="primary" onClick={runOptimization}>Optimiser la transmission <span>→</span></button></section>

      {optimizationError && <section className="panel results"><div className="section-title"><span className="step">!</span><div><h2>Calcul interrompu</h2><p>Aucun réglage incohérent ne sera proposé.</p></div></div><p className="hint">{optimizationError}</p><div className="result-actions"><button className="secondary" onClick={() => setOptimizationError(null)}>Fermer</button></div></section>}

      {optimized && <section className="panel results">
        <div className="section-title"><span className="step">04</span><div><h2>Proposition optimisée</h2><p>Proposition calculée avec le moteur, la boîte et les essais disponibles</p></div></div>
        <div className="result-cards"><div><small>RUPTEUR ACTUEL</small><strong>{optimized.limiter.toLocaleString('fr-FR')} <i>tr/min</i></strong></div><div><small>COUPURE PAR PASSAGE</small><strong>{optimized.shiftCutMs} <i>ms</i></strong></div><div><small>RAPPORT FINAL PROPOSÉ</small><strong>{optimized.finalDrive.toFixed(3)}</strong></div></div>
        <div className="compare"><div className="compare-head"><span>Rapport</span><span>Ratio</span><span>Passage conseillé</span><span>Après passage</span></div>{optimized.gears.map((g, i) => <div className="compare-row" key={i}><b>{i + 1}</b><span>{g.toFixed(3)}</span><strong>{i < optimized.shifts.length ? `${optimized.shifts[i].shiftRpm.toLocaleString('fr-FR')} tr/min` : '—'}</strong><span>{i < optimized.shifts.length ? `${optimized.shifts[i].afterShiftRpm.toLocaleString('fr-FR')} tr/min` : '—'}</span></div>)}</div>
        {bestTest && <div className="empirical-result"><h3>Référence issue de tes essais</h3><p>Meilleur temps enregistré : <strong>{bestTest.arrival.time} s</strong> (essai du {bestTest.date}). {currentSetupMatchesBest ? 'La boîte actuelle correspond à ce meilleur essai.' : 'La boîte actuelle est différente du meilleur essai enregistré.'}</p><p>Réglages du meilleur essai : RF {bestTest.setup.finalDrive.toFixed(3)} · ECU {bestTest.setup.limiter} · {bestTest.setup.gears.length} rapports.</p><p>Les temps cumulés et les régimes enregistrés servent de données réelles de calibration. Le meilleur essai comparable devient le point de départ empirique des propositions suivantes.</p></div>}
        <p className="hint">La proposition combine l’étagement calculé à partir des courbes moteur, le retour de départ, le régime d’arrivée et le meilleur essai comparable ({optimized.empiricalTests} essai(s) exploitable(s) et {optimized.measuredPassages} passage(s) mesuré(s)). {optimized.basedOnBestTest ? 'Les réglages du meilleur essai servent de référence empirique.' : 'Il s’agit de la première calibration : le prochain essai permettra de confronter cette proposition au résultat réel.'} Le temps exact sur 1 mile n’est pas simulé : sans poids, diamètre de roue ni modèle de résistance du jeu, le calculateur ne prétend pas prédire un chrono.</p>
        <div className="result-actions"><button className="secondary" onClick={() => setOptimized(null)}>Fermer</button><button className="primary" onClick={applyOptimized}>Appliquer ces réglages</button></div>
      </section>}
    </div>
    <footer><span>NITRONATION GEARBOX LAB</span><span>Calculs locaux · Aucune donnée envoyée</span></footer>
  </main>
}

export default App
