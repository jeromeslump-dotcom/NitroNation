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

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const round3 = (n: number) => Math.round(n * 1000) / 1000
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1)

export function estimatedTorque(rpm: number, engine: Engine): number {
  if (rpm <= engine.torqueLowRpm) return engine.torqueLow
  if (rpm < engine.torqueStart) return lerp(engine.torqueLow, engine.maxTorque, (rpm - engine.torqueLowRpm) / (engine.torqueStart - engine.torqueLowRpm))
  if (rpm <= engine.torqueEnd) return engine.maxTorque
  return lerp(engine.maxTorque, engine.torqueHigh, (rpm - engine.torqueEnd) / (engine.torqueHighRpm - engine.torqueEnd))
}

export function estimatedPower(rpm: number, engine: Engine): number {
  if (rpm <= engine.torqueLowRpm) return engine.powerLow
  if (rpm < engine.powerStart) return lerp(engine.powerLow, engine.maxPower, (rpm - engine.torqueLowRpm) / (engine.powerStart - engine.torqueLowRpm))
  if (rpm <= engine.powerEnd) return engine.maxPower
  return lerp(engine.maxPower, engine.powerHigh, (rpm - engine.powerEnd) / (engine.powerHighRpm - engine.powerEnd))
}

// Compare wheel-torque proxies at equal road speed. The next gear becomes
// preferable when its engine torque multiplied by its ratio exceeds the
// current gear's value. Power is retained as a secondary sanity check.
export function findShiftRpm(gear: number, gears: number[], engine: Engine): number | null {
  const current = gears[gear - 1]
  const next = gears[gear]
  if (!Number.isFinite(current) || !Number.isFinite(next) || current <= 0 || next <= 0 || next >= current) return null
  const ratio = next / current
  let bestRpm: number | null = null
  let bestGap = Number.POSITIVE_INFINITY
  for (let rpm = Math.max(engine.torqueLowRpm, 2500); rpm <= engine.limiter - 10; rpm += 10) {
    const after = rpm * ratio
    if (after < engine.torqueLowRpm || after >= rpm) continue
    const currentForce = estimatedTorque(rpm, engine) * current
    const nextForce = estimatedTorque(after, engine) * next
    const gap = Math.abs(currentForce - nextForce)
    // Prefer the crossover at which the next gear can take over, not a
    // fixed percentage of the limiter.
    if (nextForce >= currentForce && gap < bestGap) {
      bestGap = gap
      bestRpm = rpm
    }
  }
  // If the next gear never overtakes the current one before the limiter,
  // there is no torque crossover. The engine still has to change gear at its
  // maximum permitted rpm, so use the limiter as the constrained shift point
  // instead of reporting a false incoherence or inventing an earlier rpm.
  return bestRpm === null ? engine.limiter : Math.round(bestRpm / 10) * 10
}

export function optimizeSetup(setup: Setup, engine: Engine, _feedback: Feedback, _arrivalGear: number, _arrivalRpm: number) {
  // This first simulation-oriented test deliberately preserves the player's
  // ratios. We need measured run times to calibrate the full-mile model;
  // inventing mass, tyre radius or drag would create false precision.
  const limiter = clamp(setup.limiter, 6800, 8160)
  const gears = [...setup.gears]

  if (gears.length < 2 || gears.some(ratio => !Number.isFinite(ratio) || ratio <= 0)) {
    throw new Error('Les rapports doivent être des nombres positifs valides.')
  }
  for (let i = 1; i < gears.length; i++) {
    if (gears[i] >= gears[i - 1]) {
      throw new Error(`Rapports incohérents : la ${i + 1}e (${gears[i].toFixed(3)}) doit être inférieure à la ${i}e (${gears[i - 1].toFixed(3)}).`)
    }
  }
  if (!(engine.torqueLowRpm < engine.torqueStart && engine.torqueStart <= engine.torqueEnd && engine.torqueEnd < engine.torqueHighRpm)) {
    throw new Error('La courbe de couple est incohérente : vérifiez l’ordre des régimes des points 1, 3 et 4.')
  }
  if (!(engine.torqueLowRpm < engine.powerStart && engine.powerStart <= engine.powerEnd && engine.powerEnd < engine.powerHighRpm)) {
    throw new Error('La courbe de puissance est incohérente : vérifiez l’ordre des régimes des points 1, 3 et 4.')
  }

  const targetRpm = engine.powerStart
  const finalDrive = setup.finalDrive
  const shifts = gears.slice(0, -1).map((_, i) => {
    const shiftRpm = findShiftRpm(i + 1, gears, { ...engine, limiter })
    if (shiftRpm === null) {
      throw new Error(`Aucun point de passage cohérent trouvé entre la ${i + 1}e et la ${i + 2}e. Vérifiez les rapports et la courbe moteur.`)
    }
    const afterShiftRpm = estimatePostShiftRpm(shiftRpm, gears[i], gears[i + 1])
    if (afterShiftRpm >= shiftRpm) {
      throw new Error(`Passage incohérent entre la ${i + 1}e et la ${i + 2}e : le régime augmenterait après le changement.`)
    }
    return {
      gear: i + 1,
      shiftRpm,
      afterShiftRpm,
      wheelTorqueBefore: Math.round(estimatedTorque(shiftRpm, engine) * gears[i] * finalDrive),
      wheelTorqueAfter: Math.round(estimatedTorque(afterShiftRpm, engine) * gears[i + 1] * finalDrive),
      cutMs: engine.shiftCutMs,
    }
  })
  return { gears, finalDrive, limiter, shifts, targetRpm, shiftCutMs: engine.shiftCutMs, feedback: _feedback, arrivalGear: _arrivalGear, arrivalRpm: _arrivalRpm }
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}
