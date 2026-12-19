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
  const current = gears[gear - 1]
  const next = gears[gear]
  if (!current || !next || next >= current) return engine.limiter - 100

  const ratio = next / current
  let bestRpm = engine.limiter - 100
  let bestPower = -1
  const minRpm = Math.max(engine.torqueStart, 2500)

  // At equal road speed, engine RPM after the shift is proportional to the
  // ratio change. Choose the point that maximizes the weaker of the two
  // available power values (before and after the shift).
  for (let rpm = minRpm; rpm <= engine.limiter - 10; rpm += 10) {
    const after = rpm * ratio
    if (after < 2500 || after >= rpm) continue
    const usablePower = Math.min(
      estimatedPower(rpm, engine),
      estimatedPower(after, engine),
    )
    if (usablePower > bestPower) {
      bestPower = usablePower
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

  // Keep the first and last gear as the two anchors, then distribute every
  // intermediate ratio geometrically between them. This uses the full
  // available range instead of squeezing all gears around the last ratio.
  let firstRatio = clamp(setup.gears[0] ?? 3.1, 0.4, 5)
  const lastRatio = clamp(setup.gears[gearCount - 1] ?? 1, 0.4, 5)

  // The feedback is deliberately modest: it adjusts the launch ratio, while
  // the complete progression is recalculated from the two endpoints.
  if (feedback === 'spin') firstRatio *= 0.92
  if (feedback === 'drop') firstRatio *= 0.97

  // Repair invalid or reversed endpoints before interpolating.
  firstRatio = clamp(firstRatio, lastRatio * 1.08, 5)
  const step = Math.pow(lastRatio / firstRatio, 1 / Math.max(gearCount - 1, 1))
  const gears = Array.from({ length: gearCount }, (_, i) =>
    round3(firstRatio * Math.pow(step, i))
  )

  // Rounding must not create equal or ascending adjacent ratios.
  for (let i = 1; i < gears.length; i++) {
    if (gears[i] >= gears[i - 1]) {
      gears[i] = round3(Math.max(0.4, gears[i - 1] - 0.001))
    }
  }
  // Keep the final ratio at its original anchor, provided the sequence allows it.
  gears[gears.length - 1] = round3(Math.min(lastRatio, gears[gears.length - 2] - 0.001))

  let finalDrive = setup.finalDrive
  if (arrivalGear === gearCount && arrivalRpm > 0) {
    const correction = clamp(targetRpm / arrivalRpm, 0.92, 1.08)
    finalDrive = round3(clamp(finalDrive * correction, 1, 5))
  }

  const shiftEngine = { ...engine, limiter: optimizedLimiter }
  const shifts = gears.slice(0, -1).map((_, i) => {
    const shiftRpm = findShiftRpm(i + 1, gears, shiftEngine)
    return {
      gear: i + 1,
      shiftRpm,
      afterShiftRpm: estimatePostShiftRpm(shiftRpm, gears[i], gears[i + 1]),
    }
  })

  return { gears, finalDrive, limiter: optimizedLimiter, shifts, targetRpm }
}

export function estimatePostShiftRpm(rpm: number, from: number, to: number) {
  return Math.round(rpm * to / from)
}
