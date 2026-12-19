export type Engine = {
  maxTorque: number
  torqueStart: number
  torqueEnd: number
  maxPower: number
  powerRpm: number
  limiter: number
}
export type Setup = { gears: number[]; finalDrive: number; limiter: number }
export type Feedback = 'spin' | 'good' | 'drop' | 'unknown'

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const round3 = (n: number) => Math.round(n * 1000) / 1000

// Approximation built from the few engine values entered by the player.
// It is a guide curve, not a reconstruction of the game's actual dyno graph.
export function estimatedPower(rpm: number, engine: Engine): number {
  const peakTorquePower = engine.maxTorque * rpm / 9550
  const torqueAtPowerPeak = engine.maxPower * 9550 / Math.max(engine.powerRpm, 1)
  let torque: number
  if (rpm <= engine.torqueStart) torque = engine.maxTorque * (0.78 + 0.22 * rpm / Math.max(engine.torqueStart, 1))
  else if (rpm <= engine.torqueEnd) torque = engine.maxTorque
  else if (rpm <= engine.powerRpm) {
    const span = Math.max(engine.powerRpm - engine.torqueEnd, 1)
    const t = clamp((rpm - engine.torqueEnd) / span, 0, 1)
    torque = engine.maxTorque + (torqueAtPowerPeak - engine.maxTorque) * t
  } else {
    const span = Math.max(engine.limiter - engine.powerRpm, 1)
    const t = clamp((rpm - engine.powerRpm) / span, 0, 1)
    torque = torqueAtPowerPeak * (1 - 0.18 * t)
  }
  return Math.min(engine.maxPower * 1.04, Math.max(0, Math.min(peakTorquePower, torque * rpm / 9550)))
}

export function findShiftRpm(gear: number, gears: number[], engine: Engine): number {
  const next = gears[gear]
  const current = gears[gear - 1]
  if (!next || !current) return engine.limiter - 100
  const ratio = next / current
  let bestRpm = engine.limiter - 100
  let bestPower = -1
  const minRpm = Math.max(engine.torqueStart, 2500)
  for (let rpm = minRpm; rpm <= engine.limiter; rpm += 10) {
    const after = rpm * ratio
    if (after < 2500 || after > engine.limiter) continue
    const wheelPower = Math.min(estimatedPower(rpm, engine), estimatedPower(after, engine))
    if (wheelPower > bestPower) {
      bestPower = wheelPower
      bestRpm = rpm
    }
  }
  return Math.round(bestRpm / 10) * 10
}

export function optimizeSetup(setup: Setup, engine: Engine, feedback: Feedback, arrivalGear: number, arrivalRpm: number) {
  const targetRpm = clamp(engine.powerRpm, engine.torqueEnd, engine.limiter - 100)
  const gears = [...setup.gears]
  // Keep the existing top ratio as an anchor; distribute the other ratios to
  // aim for a useful post-shift RPM. This is a starting proposal, not game telemetry.
  for (let i = gears.length - 2; i >= 0; i--) {
    const desiredDrop = clamp(targetRpm * 0.88, engine.torqueStart, engine.limiter - 300) / engine.limiter
    gears[i] = round3(gears[i + 1] / clamp(desiredDrop, 0.55, 0.88))
  }
  if (feedback === 'spin') gears[0] = round3(gears[0] * 0.94)
  if (feedback === 'drop' && gears.length > 1) {
    // A large RPM fall can come from either ratio: close the 1st-to-2nd gap.
    gears[0] = round3(gears[1] * clamp(gears[0] / gears[1], 1.03, 1.18))
  }
  const bounded = gears.map((g, i) => round3(clamp(g, 0.4, 5)))
  for (let i = 1; i < bounded.length; i++) {
    if (bounded[i] >= bounded[i - 1]) bounded[i] = round3(Math.max(0.4, bounded[i - 1] - 0.05))
  }
  let finalDrive = setup.finalDrive
  if (arrivalGear === setup.gears.length && arrivalRpm > 0) {
    const correction = clamp(targetRpm / arrivalRpm, 0.92, 1.08)
    finalDrive = round3(clamp(finalDrive * correction, 1, 5))
  }
  const optimizedLimiter = Math.round(clamp(Math.min(engine.limiter, Math.max(targetRpm + 250, engine.powerRpm + 300)), 6800, 8160) / 10) * 10
  const shifts = bounded.slice(0, -1).map((_, i) => {
    const rpm = findShiftRpm(i + 1, bounded, { ...engine, limiter: optimizedLimiter })
    return { gear: i + 1, shiftRpm: rpm, afterShiftRpm: Math.round(rpm * bounded[i + 1] / bounded[i]) }
  })
  return { gears: bounded, finalDrive, limiter: optimizedLimiter, shifts, targetRpm }
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}
