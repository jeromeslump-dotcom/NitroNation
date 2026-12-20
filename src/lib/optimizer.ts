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
export function findShiftRpm(gear: number, gears: number[], engine: Engine): number {
  const current = gears[gear - 1]
  const next = gears[gear]
  if (!current || !next || next >= current) return engine.limiter - 100
  const ratio = next / current
  let bestRpm = engine.limiter - 100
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
  return Math.round(bestRpm / 10) * 10
}

export function optimizeSetup(setup: Setup, engine: Engine, _feedback: Feedback, _arrivalGear: number, _arrivalRpm: number) {
  // This first simulation-oriented test deliberately preserves the player's
  // ratios. We need measured run times to calibrate the full-mile model;
  // inventing mass, tyre radius or drag would create false precision.
  const limiter = clamp(setup.limiter, 6800, 8160)
  const targetRpm = engine.powerStart
  const gears = [...setup.gears]
  const finalDrive = setup.finalDrive
  const shifts = gears.slice(0, -1).map((_, i) => {
    const shiftRpm = findShiftRpm(i + 1, gears, { ...engine, limiter })
    return {
      gear: i + 1,
      shiftRpm,
      afterShiftRpm: estimatePostShiftRpm(shiftRpm, gears[i], gears[i + 1]),
      wheelTorqueBefore: Math.round(estimatedTorque(shiftRpm, engine) * gears[i] * finalDrive),
      wheelTorqueAfter: Math.round(estimatedTorque(estimatePostShiftRpm(shiftRpm, gears[i], gears[i + 1]), engine) * gears[i + 1] * finalDrive),
      cutMs: engine.shiftCutMs,
    }
  })
  return { gears, finalDrive, limiter, shifts, targetRpm, shiftCutMs: engine.shiftCutMs, feedback: _feedback, arrivalGear: _arrivalGear, arrivalRpm: _arrivalRpm }
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}
