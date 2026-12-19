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
    // At a given road speed, compare the available engine power before and
    // after the shift. The weaker side is the limiting point of the change.
    const wheelPower = Math.min(estimatedPower(rpm, engine), estimatedPower(after, engine))
    if (wheelPower > bestPower) {
      bestPower = wheelPower
      bestRpm = rpm
    }
  }
  return Math.round(bestRpm / 10) * 10
}

export function optimizeSetup(setup: Setup, engine: Engine, feedback: Feedback, arrivalGear: number, arrivalRpm: number) {
  const optimizedLimiter = Math.round(
    clamp(Math.min(engine.limiter, Math.max(engine.powerRpm + 300, engine.torqueEnd + 500)), 6800, 8160) / 10
  ) * 10
  const targetRpm = clamp(engine.powerRpm, engine.torqueEnd, optimizedLimiter - 300)
  const gearCount = setup.gears.length

  // Build a smooth, geometric progression instead of repeatedly dividing
  // ratios until they hit the 5.000 ceiling (which created flat 5.000/4.950
  // steps in the previous version).
  const desiredShiftRpm = Math.max(targetRpm + 100, optimizedLimiter - 100)
  let step = clamp(targetRpm / desiredShiftRpm, 0.65, 0.93)
  const lastIndex = gearCount - 1
  let lastRatio = clamp(setup.gears[lastIndex] ?? 1, 0.4, 5)

  // Keep the last ratio as the anchor where possible. If it would force the
  // first gear above 5.000, lower the anchor enough to make the whole box fit.
  const largestFeasibleLast = 5 * Math.pow(step, lastIndex)
  lastRatio = Math.min(lastRatio, largestFeasibleLast)
  lastRatio = Math.max(0.4, lastRatio)

  const minimumStep = Math.pow(lastRatio / 5, 1 / Math.max(lastIndex, 1))
  const maximumStep = Math.pow(lastRatio / 0.4, 1 / Math.max(lastIndex, 1))
  step = clamp(step, minimumStep, Math.min(0.95, maximumStep))

  const gears = Array.from({ length: gearCount }, (_, i) =>
    round3(lastRatio / Math.pow(step, lastIndex - i))
  )

  // First-gear feedback is a small test adjustment, not a measurement of grip.
  if (feedback === 'spin' && gears.length > 1) {
    gears[0] = round3(gears[0] * 0.92)
  } else if (feedback === 'drop' && gears.length > 1) {
    // Close the 1st-to-2nd gap gently; a large RPM drop can also be caused by
    // the second ratio, so avoid a large correction to first gear alone.
    gears[0] = round3(gears[0] * 0.97)
    gears[1] = round3(Math.min(gears[0] - 0.05, gears[1] * 1.02))
  }

  const bounded = gears.map(g => round3(clamp(g, 0.4, 5)))
  // Preserve a strictly descending sequence after rounding and feedback.
  for (let i = 1; i < bounded.length; i++) {
    if (bounded[i] >= bounded[i - 1]) {
      bounded[i] = round3(Math.max(0.4, bounded[i - 1] - 0.05))
    }
  }

  let finalDrive = setup.finalDrive
  if (arrivalGear === gearCount && arrivalRpm > 0) {
    const correction = clamp(targetRpm / arrivalRpm, 0.92, 1.08)
    finalDrive = round3(clamp(finalDrive * correction, 1, 5))
  }

  const shifts = bounded.slice(0, -1).map((_, i) => {
    const shiftRpm = findShiftRpm(i + 1, bounded, { ...engine, limiter: optimizedLimiter })
    return {
      gear: i + 1,
      shiftRpm,
      afterShiftRpm: estimatePostShiftRpm(shiftRpm, bounded[i], bounded[i + 1]),
    }
  })
  return { gears: bounded, finalDrive, limiter: optimizedLimiter, shifts, targetRpm }
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}
