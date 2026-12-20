export type Engine = {
  torqueLowRpm: number
  torqueLow: number
  maxTorque: number
  torqueStart: number
  torqueEnd: number
  torqueHighRpm: number
  torqueHigh: number
  powerLow: number
  maxPower: number
  powerStart: number
  powerEnd: number
  powerHighRpm: number
  powerHigh: number
  shiftCutMs: number
  limiter: number
}
export type Setup = { gears: number[]; finalDrive: number; limiter: number }
export type Feedback = 'spin' | 'good' | 'drop' | 'unknown'
export type LearningTest = {
  setup: Setup
  engine: Omit<Engine, 'limiter'>
  shiftCutMs: number
  arrival: { time: string; rpm: string; speed: string }
  arrivalGear: number
  passages: { time: string; rpm: string; speed: string }[]
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const round3 = (n: number) => Math.round(n * 1000) / 1000
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1)

export function estimatedTorque(rpm: number, engine: Engine): number {
  if (rpm <= engine.torqueLowRpm) return engine.torqueLow
  if (rpm < engine.torqueStart) return lerp(engine.torqueLow, engine.maxTorque, (rpm - engine.torqueLowRpm) / (engine.torqueStart - engine.torqueLowRpm))
  if (rpm <= engine.torqueEnd || engine.torqueHighRpm <= engine.torqueEnd) return engine.maxTorque
  return lerp(engine.maxTorque, engine.torqueHigh, (rpm - engine.torqueEnd) / (engine.torqueHighRpm - engine.torqueEnd))
}

export function estimatedPower(rpm: number, engine: Engine): number {
  if (rpm <= engine.torqueLowRpm) return engine.powerLow
  if (rpm < engine.powerStart) return lerp(engine.powerLow, engine.maxPower, (rpm - engine.torqueLowRpm) / (engine.powerStart - engine.torqueLowRpm))
  if (rpm <= engine.powerEnd || engine.powerHighRpm <= engine.powerEnd) return engine.maxPower
  return lerp(engine.maxPower, engine.powerHigh, (rpm - engine.powerEnd) / (engine.powerHighRpm - engine.powerEnd))
}

function validate(setup: Setup, engine: Engine) {
  if (setup.gears.length < 2 || setup.gears.some(r => !Number.isFinite(r) || r < 0.4 || r > 5)) throw new Error('Les rapports doivent être compris entre 0,400 et 5,000.')
  for (let i = 1; i < setup.gears.length; i++) if (setup.gears[i] >= setup.gears[i - 1]) throw new Error(`Rapports incohérents : la ${i + 1}e doit être inférieure à la ${i}e.`)
  if (!(engine.torqueLowRpm < engine.torqueStart && engine.torqueStart <= engine.torqueEnd && engine.torqueEnd <= engine.torqueHighRpm)) throw new Error('La courbe de couple est incohérente : vérifiez les régimes des points 1, 3 et 4.')
  if (!(engine.torqueLowRpm < engine.powerStart && engine.powerStart <= engine.powerEnd && engine.powerEnd <= engine.powerHighRpm)) throw new Error('La courbe de puissance est incohérente : vérifiez les régimes des points 1, 3 et 4.')
  if (engine.shiftCutMs < 0 || !Number.isFinite(engine.shiftCutMs)) throw new Error('La durée de coupure doit être un nombre positif.')
}

function engineSweetSpot(engine: Engine, limiter: number) {
  let bestRpm = engine.torqueStart
  let bestScore = -Infinity
  const maxTorque = Math.max(engine.maxTorque, 1)
  const maxPower = Math.max(engine.maxPower, 1)
  const ceiling = Math.min(limiter - 100, engine.torqueHighRpm)
  for (let rpm = Math.max(1000, engine.torqueLowRpm); rpm <= ceiling; rpm += 10) {
    // Normalize Nm and kW before combining them: torque remains primary,
    // power is a secondary check rather than being added in raw units.
    const score = 0.65 * estimatedTorque(rpm, engine) / maxTorque + 0.35 * estimatedPower(rpm, engine) / maxPower
    if (score > bestScore) { bestScore = score; bestRpm = rpm }
  }
  return Math.round(bestRpm / 10) * 10
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}

export function findShiftRpm(gear: number, gears: number[], engine: Engine): number | null {
  const current = gears[gear - 1]
  const next = gears[gear]
  if (!Number.isFinite(current) || !Number.isFinite(next) || current <= 0 || next <= 0 || next >= current) return null
  let bestRpm: number | null = null
  let bestScore = -Infinity
  const maxShift = Math.min(engine.limiter - 100, engine.torqueHighRpm)
  for (let rpm = Math.max(engine.torqueLowRpm, 2500); rpm <= maxShift; rpm += 10) {
    const after = estimatePostShiftRpm(rpm, current, next)
    if (after < engine.torqueLowRpm || after >= rpm) continue
    const beforeForce = estimatedTorque(rpm, engine) * current
    const afterForce = estimatedTorque(after, engine) * next
    // A small preference for shifting before the current gear falls off,
    // while accounting for the real, vehicle-specific interruption.
    const balance = Math.min(beforeForce, afterForce) + 0.08 * Math.max(beforeForce, afterForce)
    const cutPenalty = engine.shiftCutMs * 0.00002 * beforeForce
    const score = balance - cutPenalty
    if (score > bestScore) { bestScore = score; bestRpm = rpm }
  }
  return bestRpm === null ? maxShift : bestRpm
}

function sameEngine(a: Omit<Engine, 'limiter'>, b: Engine) {
  const keys: (keyof Omit<Engine, 'limiter'>)[] = ['torqueLowRpm', 'torqueLow', 'maxTorque', 'torqueStart', 'torqueEnd', 'torqueHighRpm', 'torqueHigh', 'powerLow', 'maxPower', 'powerStart', 'powerEnd', 'powerHighRpm', 'powerHigh', 'shiftCutMs']
  return keys.every(key => Math.abs(a[key] - b[key]) / Math.max(Math.abs(b[key]), 1) < 0.08)
}

export function optimizeSetup(
  setup: Setup,
  engine: Engine,
  feedback: Feedback,
  arrivalGear: number,
  arrivalRpm: number,
  arrivalTime = 0,
  tests: LearningTest[] = [],
) {
  const limiter = clamp(setup.limiter, 6800, 8160)
  const model = { ...engine, limiter }
  validate(setup, model)

  // Use the fastest measured configuration as an empirical anchor when it
  // belongs to the same engine and has the same number of gears.
  const comparable = tests.filter(t =>
    Number(t.arrival.time.replace(',', '.')) > 0
    && t.setup.gears.length === setup.gears.length
    && sameEngine(t.engine, engine),
  ).sort((a, b) => Number(a.arrival.time.replace(',', '.')) - Number(b.arrival.time.replace(',', '.')))
  const bestMeasured = comparable[0]
  const base = bestMeasured ? {
    gears: [...bestMeasured.setup.gears],
    finalDrive: bestMeasured.setup.finalDrive,
    limiter: bestMeasured.setup.limiter,
  } : { gears: [...setup.gears], finalDrive: setup.finalDrive, limiter }

  const sweetRpm = engineSweetSpot(model, limiter)
  // Re-space gears around the engine's useful range. Keep first gear as the
  // player's launch reference; adapt the remaining gears progressively.
  const suggestedGears = [...base.gears]
  const shiftCeiling = Math.min(limiter - 100, engine.torqueHighRpm)
  const theoreticalDrop = clamp(sweetRpm / shiftCeiling, 0.62, 0.90)
  // Measured post-shift RPMs are valuable feedback: they show how much
  // engine speed the real game actually drops between gears.
  const measuredDrops = comparable.flatMap(test => {
    const events = [...test.passages, test.arrival].map(row => ({
      time: Number(row.time.replace(',', '.')),
      speed: Number(row.speed.replace(',', '.')),
      rpm: Number(row.rpm.replace(',', '.')),
    }))
    const drops: number[] = []
    for (let i = 1; i < events.length; i++) {
      const previous = events[i - 1]
      const current = events[i]
      if (previous.time > 0 && current.time > previous.time && previous.speed > 0 && current.speed > 0 && previous.rpm > 0 && current.rpm > 0) {
        // RPM / road-speed is proportional to the engaged gear ratio.
        // Comparing consecutive measured passages cancels wheel diameter
        // and gives the real ratio spacing without needing vehicle mass.
        drops.push((current.rpm / current.speed) / (previous.rpm / previous.speed))
      }
    }
    return drops.filter(drop => drop >= 0.4 && drop <= 1)
  }).sort((a, b) => a - b)
  const middle = Math.floor(measuredDrops.length / 2)
  const empiricalDrop = measuredDrops.length
    ? (measuredDrops.length % 2 ? measuredDrops[middle] : (measuredDrops[middle - 1] + measuredDrops[middle]) / 2)
    : null
  const targetDrop = empiricalDrop === null
    ? theoreticalDrop
    : clamp(theoreticalDrop * 0.65 + clamp(empiricalDrop, 0.62, 0.90) * 0.35, 0.62, 0.90)
  for (let i = 1; i < suggestedGears.length; i++) {
    const currentDrop = base.gears[i] / base.gears[i - 1]
    // Blend the theoretical target with the proven spacing instead of
    // radically rebuilding the whole gearbox from one race.
    const adjustedDrop = clamp(currentDrop * 0.65 + targetDrop * 0.35, 0.55, 0.95)
    suggestedGears[i] = round3(suggestedGears[i - 1] * adjustedDrop)
  }

  // First-gear feedback only changes the launch ratio, not the whole box.
  if (feedback === 'spin') suggestedGears[0] = round3(clamp(suggestedGears[0] * 0.97, 0.4, 5))
  if (feedback === 'drop') suggestedGears[0] = round3(clamp(suggestedGears[0] * 1.03, 0.4, 5))
  // Keep the ratios strictly descending and inside the game's input range.
  for (let i = 1; i < suggestedGears.length; i++) {
    suggestedGears[i] = round3(Math.min(suggestedGears[i], suggestedGears[i - 1] - 0.001))
    if (suggestedGears[i] < 0.4) throw new Error('L’étagement calculé sort de la plage autorisée. Vérifiez le nombre de rapports et la courbe moteur.')
  }

  let finalDrive = base.finalDrive
  let arrivalTargetRpm = sweetRpm
  const baseMatchesCurrent = base.gears.length === setup.gears.length
    && base.gears.every((ratio, i) => Math.abs(ratio - setup.gears[i]) < 0.0005)
    && Math.abs(base.finalDrive - setup.finalDrive) < 0.0005
    && base.limiter === setup.limiter
  if (baseMatchesCurrent && arrivalRpm > 0 && arrivalGear >= 1 && arrivalGear <= base.gears.length) {
    // A first measurement is only a calibration point. Limit the first
    // correction to 4% so one run cannot produce a drastic final-drive jump.
    const correction = clamp(arrivalTargetRpm / arrivalRpm, 0.96, 1.04)
    finalDrive = round3(clamp(base.finalDrive * correction, 1, 5))
  }

  const optimizedSetup: Setup = { gears: suggestedGears, finalDrive, limiter }
  const shifts = suggestedGears.slice(0, -1).map((_, i) => {
    const shiftRpm = findShiftRpm(i + 1, suggestedGears, model)
    if (shiftRpm === null) throw new Error(`Aucun passage cohérent trouvé entre les rapports ${i + 1} et ${i + 2}.`)
    const afterShiftRpm = estimatePostShiftRpm(shiftRpm, suggestedGears[i], suggestedGears[i + 1])
    return {
      gear: i + 1,
      shiftRpm,
      afterShiftRpm,
      wheelTorqueBefore: Math.round(estimatedTorque(shiftRpm, model) * suggestedGears[i] * finalDrive),
      wheelTorqueAfter: Math.round(estimatedTorque(afterShiftRpm, model) * suggestedGears[i + 1] * finalDrive),
      cutMs: engine.shiftCutMs,
    }
  })

  return {
    ...optimizedSetup,
    shifts,
    targetRpm: sweetRpm,
    arrivalTargetRpm,
    shiftCutMs: engine.shiftCutMs,
    feedback,
    arrivalGear,
    arrivalRpm,
    arrivalTime,
    empiricalTests: comparable.length,
    measuredPassages: measuredDrops.length,
    empiricalDrop,
    bestMeasuredTime: bestMeasured ? Number(bestMeasured.arrival.time.replace(',', '.')) : null,
    basedOnBestTest: Boolean(bestMeasured),
    estimatedOnly: true,
  }
}
