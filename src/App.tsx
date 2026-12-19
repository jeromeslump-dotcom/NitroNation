import { useMemo, useState } from 'react'
import { estimatePostShiftRpm, optimizeSetup, type Feedback, type Setup } from './lib/optimizer'

const initialSetup: Setup = { gears: [3.10, 2.25, 1.72, 1.38, 1.16, 1.00], finalDrive: 3.20, limiter: 7600 }
const number = (v: string, fallback: number) => Number.isFinite(Number(v)) ? Number(v) : fallback

function App() {
  const [engine, setEngine] = useState({ maxTorque: 2100, torqueStart: 4500, torqueEnd: 5500, maxPower: 1300, powerRpm: 6500 })
  const [setup, setSetup] = useState<Setup>(initialSetup)
  const [feedback, setFeedback] = useState<Feedback>('unknown')
  const [arrivalGear, setArrivalGear] = useState(6)
  const [arrivalRpm, setArrivalRpm] = useState(6200)
  const [optimized, setOptimized] = useState<ReturnType<typeof optimizeSetup> | null>(null)
  const fullEngine = { ...engine, limiter: setup.limiter }
  const ratioRows = useMemo(() => setup.gears.map((ratio, i) => ({
    gear: i + 1, ratio, nextRpm: i < setup.gears.length - 1 ? estimatePostShiftRpm(setup.limiter - 100, ratio, setup.gears[i + 1]) : null,
  })), [setup])
  const updateGearCount = (count: number) => setSetup(s => ({ ...s, gears: count > s.gears.length ? [...s.gears, ...Array.from({ length: count - s.gears.length }, (_, i) => Number((0.92 - i * 0.06).toFixed(3)))] : s.gears.slice(0, count) }))
  const updateGear = (index: number, value: number) => setSetup(s => ({ ...s, gears: s.gears.map((g, i) => i === index ? value : g) }))
  const runOptimization = () => setOptimized(optimizeSetup(setup, fullEngine, feedback, arrivalGear, arrivalRpm))
  const applyOptimized = () => {
    if (!optimized) return
    setSetup({ gears: optimized.gears, finalDrive: optimized.finalDrive, limiter: optimized.limiter })
    setOptimized(null)
  }

  return <main className="shell">
    <header className="topbar"><div className="brand"><span className="brand-mark">N</span><div><strong>NITRONATION</strong><small>GEARBOX LAB · 1 MILE</small></div></div><span className="badge">CALCULATEUR BÊTA</span></header>
    <section className="hero"><div className="eyebrow">RÉGLAGE DE TRANSMISSION</div><h1>Trouvez le bon <em>étagement.</em></h1><p>Renseignez votre moteur et votre boîte actuelle. Le calculateur propose une base à tester sur la piste.</p></section>

    <div className="layout">
      <section className="panel">
        <div className="section-title"><span className="step">01</span><div><h2>Caractéristiques moteur</h2><p>Valeurs relevées dans le jeu</p></div></div>
        <div className="field-grid">
          <label className="unit-nm">Couple maximal <span>Nm</span><input type="number" min="1" value={engine.maxTorque} onChange={e => setEngine({ ...engine, maxTorque: number(e.target.value, 1) })}/></label>
          <label className="unit-kw">Puissance maximale <span>kW</span><input type="number" min="1" value={engine.maxPower} onChange={e => setEngine({ ...engine, maxPower: number(e.target.value, 1) })}/></label>
          <label>Début du plateau de couple <span>tr/min</span><input type="number" min="1000" step="100" value={engine.torqueStart} onChange={e => setEngine({ ...engine, torqueStart: number(e.target.value, 1000) })}/></label>
          <label>Fin du plateau de couple <span>tr/min</span><input type="number" min="1000" step="100" value={engine.torqueEnd} onChange={e => setEngine({ ...engine, torqueEnd: number(e.target.value, 1000) })}/></label>
          <label className="wide">Régime de puissance maximale <span>tr/min</span><input type="number" min="1000" step="100" value={engine.powerRpm} onChange={e => setEngine({ ...engine, powerRpm: number(e.target.value, 1000) })}/></label>
        </div>
        <p className="hint">La courbe moteur est estimée à partir de ces quelques points. Plus tard, nous pourrons l'affiner avec des mesures supplémentaires.</p>
      </section>

      <section className="panel">
        <div className="section-title"><span className="step">02</span><div><h2>Transmission actuelle</h2><p>Modifiez chaque rapport indépendamment</p></div></div>
        <div className="field-grid compact">
          <label>Nombre de rapports<select value={setup.gears.length} onChange={e => updateGearCount(Number(e.target.value))}>{[4,5,6,7,8,9].map(n => <option key={n}>{n}</option>)}</select></label>
          <label>Rapport final <span>RF</span><input type="number" min="1" max="5" step="0.001" value={setup.finalDrive} onChange={e => setSetup({ ...setup, finalDrive: number(e.target.value, 1) })}/></label>
          <label className="wide">Rupteur actuel <span>tr/min</span><input type="number" min="6800" max="8160" step="10" value={setup.limiter} onChange={e => setSetup({ ...setup, limiter: number(e.target.value, 6800) })}/></label>
        </div>
        <div className="gear-list">{setup.gears.map((g, i) => <label className="gear-row" key={i}><span className="gear-number">{i + 1}</span><span className="gear-label">Rapport {i + 1}</span><input aria-label={`Rapport ${i + 1}`} type="number" min="0.4" max="5" step="0.001" value={g} onChange={e => updateGear(i, number(e.target.value, 0.4))}/><small>{i === 0 ? 'DÉPART' : i === setup.gears.length - 1 ? 'FINAL' : 'RAPPORT'}</small></label>)}</div>
      </section>

      <section className="panel">
        <div className="section-title"><span className="step">03</span><div><h2>Retour de course</h2><p>Deux informations faciles à relever à l'arrivée</p></div></div>
        <div className="field-grid compact">
          <label>Dernier rapport engagé<select value={arrivalGear} onChange={e => setArrivalGear(Number(e.target.value))}>{setup.gears.map((_, i) => <option key={i} value={i + 1}>{i + 1}{i === setup.gears.length - 1 ? ' — dernier' : ''}</option>)}</select></label>
          <label>Régime à l'arrivée <span>tr/min</span><input type="number" min="0" max="8160" step="10" value={arrivalRpm} onChange={e => setArrivalRpm(number(e.target.value, 0))}/></label>
        </div>
        <div className="feedback"><h3>Comportement en première</h3><p>Comment se passe le départ ?</p><div className="choices">
          <button className={feedback === 'spin' ? 'selected' : ''} onClick={() => setFeedback('spin')}><b>↗</b> Patine</button>
          <button className={feedback === 'good' ? 'selected' : ''} onClick={() => setFeedback('good')}><b>✓</b> Bien</button>
          <button className={feedback === 'drop' ? 'selected' : ''} onClick={() => setFeedback('drop')}><b>↘</b> Grosse chute de régime</button>
        </div></div>
      </section>

      <section className="action-panel"><div><strong>Prêt à comparer ?</strong><p>L'optimisation est une proposition de départ à valider en jeu.</p></div><button className="primary" onClick={runOptimization}>Optimiser la transmission <span>→</span></button></section>

      {optimized && <section className="panel results">
        <div className="section-title"><span className="step">04</span><div><h2>Proposition optimisée</h2><p>Comparez avant d'appliquer les réglages</p></div></div>
        <div className="result-cards"><div><small>RUPTEUR CONSEILLÉ</small><strong>{optimized.limiter.toLocaleString('fr-FR')} <i>tr/min</i></strong></div><div><small>RÉGIME CIBLE À L'ARRIVÉE</small><strong>{Math.round(optimized.targetRpm).toLocaleString('fr-FR')} <i>tr/min</i></strong></div><div><small>RAPPORT FINAL</small><strong>{optimized.finalDrive.toFixed(3)}</strong></div></div>
        <div className="compare"><div className="compare-head"><span>Rapport</span><span>Actuel</span><span>Proposé</span><span>Après passage*</span></div>{optimized.gears.map((g, i) => <div className="compare-row" key={i}><b>{i + 1}</b><span>{setup.gears[i]?.toFixed(3)}</span><strong>{g.toFixed(3)}</strong><span>{i < optimized.shifts.length ? `${optimized.shifts[i].afterShiftRpm.toLocaleString('fr-FR')} tr/min` : '—'}</span></div>)}</div>
        <p className="hint">* Régime estimé juste après le passage au régime de changement conseillé. Le modèle moteur est approximatif : vérifiez les résultats sur piste.</p>
        <div className="result-actions"><button className="secondary" onClick={() => setOptimized(null)}>Fermer</button><button className="primary" onClick={applyOptimized}>Appliquer ces réglages</button></div>
      </section>}
    </div>
    <footer><span>NITRONATION GEARBOX LAB</span><span>Calculs locaux · Aucune donnée envoyée</span></footer>
  </main>
}

export default App
