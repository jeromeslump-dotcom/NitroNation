import type { Car, ShiftPoint, TorquePoint } from './supabase';

export function circumferenceFromDiameterIn(diameterIn: number): number | null {
  if (!diameterIn || diameterIn <= 0) return null;
  return (diameterIn * 0.0254 * Math.PI);
}

export function rpmForSpeed(
  speedKmh: number,
  ratio: number,
  finalDrive: number,
  tireCircumferenceM: number
): number {
  // speed (m/s) / circumference = wheel rev/s ; wheel rev/s * (final*ratio) * 60 = engine RPM
  const wheelRevPerSec = (speedKmh / 3.6) / tireCircumferenceM;
  return Math.round(wheelRevPerSec * finalDrive * ratio * 60);
}

export function speedForRpm(
  rpm: number,
  ratio: number,
  finalDrive: number,
  tireCircumferenceM: number
): number {
  const wheelRevPerSec = rpm / 60 / (finalDrive * ratio);
  return wheelRevPerSec * tireCircumferenceM * 3.6;
}

export function torqueAtRpm(curve: TorquePoint[], rpm: number): number | null {
  if (curve.length === 0) return null;
  const sorted = [...curve].sort((a, b) => a.rpm - b.rpm);
  if (rpm <= sorted[0].rpm) return sorted[0].nm;
  const last = sorted[sorted.length - 1];
  if (rpm >= last.rpm) return last.nm;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (rpm >= a.rpm && rpm <= b.rpm) {
      const t = (rpm - a.rpm) / (b.rpm - a.rpm);
      return a.nm + t * (b.nm - a.nm);
    }
  }
  return null;
}

export function powerKwAtRpm(curve: TorquePoint[], rpm: number): number | null {
  const nm = torqueAtRpm(curve, rpm);
  if (nm === null) return null;
  return (nm * rpm) / 9549;
}

export interface GearAdvice {
  timeOnLimiterS: number | null;
  speedAtRedlineKmh: number;
  targetSpeedKmh: number;
  factor: number;
  proposedRatios: number[];
  notes: string[];
}

export function adviseGearing(
  run: { shifts: ShiftPoint[]; final_time_s: number | null; vmax_kmh: number | null },
  opts: {
    ratios: number[];
    finalDrive: number;
    tireCirc: number;
    redlineRpm: number;
  }
): GearAdvice | null {
  const { ratios, finalDrive, tireCirc, redlineRpm } = opts;
  if (!run.final_time_s || ratios.length === 0 || !finalDrive || !tireCirc || !redlineRpm) {
    return null;
  }
  const topRatio = ratios[ratios.length - 1];
  if (!topRatio || Number.isNaN(topRatio)) return null;

  const speedAtRedlineKmh = speedForRpm(redlineRpm, topRatio, finalDrive, tireCirc);
  const points = [...run.shifts].sort((a, b) => a.time_s - b.time_s);
  if (points.length < 2) return null;

  const notes: string[] = [];

  // The trap speed (vmax entered for the run) is the speed actually reached at
  // the line. If the engine is below the redline there, the car never sat on
  // the limiter at the finish: no reason to lengthen anything.
  const trapSpeed = run.vmax_kmh;
  if (trapSpeed != null && trapSpeed > 0) {
    const rpmAtLine = rpmForSpeed(trapSpeed, topRatio, finalDrive, tireCirc);
    if (rpmAtLine < redlineRpm * 0.98) {
      return {
        timeOnLimiterS: 0,
        speedAtRedlineKmh: +speedAtRedlineKmh.toFixed(1),
        targetSpeedKmh: +trapSpeed.toFixed(1),
        factor: 1,
        proposedRatios: ratios.map((r) => +r.toFixed(3)),
        notes: [
          `Vous franchissez la ligne à ${trapSpeed} km/h, soit environ ${rpmAtLine} tr/min dans le dernier rapport : vous êtes sous le rupteur (${redlineRpm} tr/min), la boîte est déjà assez longue. Aucun allongement proposé.`,
        ],
      };
    }
  }

  // The game only logs a point at each gear shift: once the car sits on the
  // limiter in top gear, no further point is recorded. So instead of looking
  // for a recorded point at the redline speed, estimate when top gear would
  // reach it from the last measured acceleration.
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const accel = (last.speed_kmh - prev.speed_kmh) / Math.max(last.time_s - prev.time_s, 0.01);
  let tReach: number | null;
  if (last.speed_kmh >= speedAtRedlineKmh) {
    // A recorded point already at/above the redline speed: interpolate the crossing.
    tReach = null;
    for (let i = 1; i < points.length; i++) {
      if (points[i].speed_kmh >= speedAtRedlineKmh) {
        const a = points[i - 1];
        const b = points[i];
        tReach =
          a.time_s +
          ((speedAtRedlineKmh - a.speed_kmh) / (b.speed_kmh - a.speed_kmh)) * (b.time_s - a.time_s);
        break;
      }
    }
  } else if (accel > 0) {
    tReach = last.time_s + (speedAtRedlineKmh - last.speed_kmh) / accel;
  } else {
    tReach = null;
  }

  if (tReach === null || tReach >= run.final_time_s) {
    return {
      timeOnLimiterS: 0,
      speedAtRedlineKmh,
      targetSpeedKmh: speedAtRedlineKmh,
      factor: 1,
      proposedRatios: ratios.map((r) => +r.toFixed(3)),
      notes: [
        'Ce run n’atteint pas le rupteur dans le dernier rapport : la boîte est déjà assez longue (ou la ligne arrive trop tôt).',
      ],
    };
  }

  const timeOnLimiterS = +(run.final_time_s - tReach).toFixed(2);

  // The car is on the limiter before the line, so its top-gear redline speed
  // IS the trap speed: propose a moderate step-lengthening (3 %) and let the
  // next run confirm the engine can pull it.
  const factor = 0.97;
  const proposedRatios = ratios.map((r) => +(r * factor).toFixed(3));

  return {
    timeOnLimiterS,
    speedAtRedlineKmh: +speedAtRedlineKmh.toFixed(1),
    targetSpeedKmh: +speedAtRedlineKmh.toFixed(1),
    factor,
    proposedRatios,
    notes,
  };
}

export function gearPairLabel(gear: number): string {
  const ord = (n: number) => (n === 1 ? '1ère' : `${n}ème`);
  return `${ord(gear)} → ${ord(gear + 1)}`;
}

export function peakPowerRpm(curve: TorquePoint[]): number | null {
  if (curve.length === 0) return null;
  const sorted = [...curve].sort((a, b) => a.rpm - b.rpm);
  if (sorted.length === 1) return sorted[0].rpm;
  let bestRpm = sorted[0].rpm;
  let bestPower = -1;
  for (let rpm = sorted[0].rpm; rpm <= sorted[sorted.length - 1].rpm; rpm += 50) {
    const nm = torqueAtRpm(sorted, rpm);
    if (nm === null) continue;
    const power = (nm * rpm) / 9549;
    if (power > bestPower) {
      bestPower = power;
      bestRpm = rpm;
    }
  }
  return Math.round(bestRpm);
}

export interface ShiftRpmCheck {
  fromGear: number;
  toGear: number;
  rpmAfterEst: number | null;
  rpmAfterReal: number | null;
  peakRpm: number | null;
  status: 'ok' | 'low' | 'na';
  suggestedRatio: number | null;
  currentRatio: number | null;
}

export function analyzeShiftRpms(
  run: { shifts: ShiftPoint[]; vmax_kmh: number | null },
  opts: {
    ratios: number[];
    finalDrive: number;
    tireCirc: number;
    torqueCurve: TorquePoint[];
    redlineRpm: number;
  }
): ShiftRpmCheck[] {
  const { ratios, finalDrive, tireCirc, torqueCurve, redlineRpm } = opts;
  if (!finalDrive || !tireCirc || ratios.length === 0) return [];
  const peak = peakPowerRpm(torqueCurve);
  const points = [...run.shifts].sort((a, b) => a.time_s - b.time_s);

  return points.map((p, i) => {
    const toGear = p.gear + 1;
    const ratioTo = ratios[toGear - 1];
    const rpmAfterEst =
      ratioTo && !Number.isNaN(ratioTo)
        ? rpmForSpeed(p.speed_kmh, ratioTo, finalDrive, tireCirc)
        : null;
    const rpmAfterReal = p.rpm ?? null;
    const rpmAfter = rpmAfterReal ?? rpmAfterEst;

    let status: ShiftRpmCheck['status'] = 'na';
    let suggestedRatio: number | null = null;
    if (rpmAfter != null && peak != null) {
      status = rpmAfter >= peak * 0.97 ? 'ok' : 'low';
      if (status === 'low' && ratioTo && !Number.isNaN(ratioTo)) {
        let target = ratioTo * (peak / rpmAfter);
        // With a longer (higher) ratio the same speed means more revs: the new
        // ratio must keep the engine under the redline at the next shift speed.
        const next = points[i + 1];
        const capSpeed = next ? next.speed_kmh : run.vmax_kmh;
        if (capSpeed && capSpeed > p.speed_kmh && redlineRpm > 0) {
          const maxRatio = redlineRpm / rpmForSpeed(capSpeed, 1, finalDrive, tireCirc);
          target = Math.min(target, maxRatio);
        }
        suggestedRatio = +target.toFixed(3);
        if (Math.abs(suggestedRatio - ratioTo) < 0.001) suggestedRatio = null;
      }
    }
    return {
      fromGear: p.gear,
      toGear,
      rpmAfterEst: rpmAfterEst === null ? null : Math.round(rpmAfterEst),
      rpmAfterReal: rpmAfterReal === null ? null : Math.round(rpmAfterReal),
      peakRpm: peak,
      status,
      suggestedRatio,
      currentRatio: ratioTo ?? null,
    };
  });
}

export interface ShiftAnalysis {
  avgSpeedDeltaKmh: number;
  shifts: {
    from: number;
    to: number;
    timeGap: number;
    speed: number;
  }[];
  issues: string[];
}

export function analyzeRun(
  run: { shifts: ShiftPoint[]; final_time_s: number | null; vmax_kmh: number | null },
  settings: { ratios: number[]; finalDrive: number | null }
): ShiftAnalysis | null {
  if (run.shifts.length < 2) return null;
  const shifts = [...run.shifts].sort((a, b) => a.time_s - b.time_s);
  const issues: string[] = [];
  const rows: ShiftAnalysis['shifts'] = [];
  for (let i = 1; i < shifts.length; i++) {
    rows.push({
      from: shifts[i - 1].gear,
      to: shifts[i].gear,
      timeGap: +(shifts[i].time_s - shifts[i - 1].time_s).toFixed(2),
      speed: shifts[i].speed_kmh,
    });
  }
  const avgGap = rows.reduce((s, r) => s + r.timeGap, 0) / rows.length;

  const lastSpeed = shifts[shifts.length - 1].speed_kmh;
  if (run.vmax_kmh != null && lastSpeed > run.vmax_kmh + 1) {
    issues.push('La vitesse au dernier passage dépasse la vmax relevée.');
  }
  if (settings.finalDrive == null) {
    issues.push('Renseignez le rapport final pour croiser avec les tours moteur.');
  }
  if (run.final_time_s == null) {
    issues.push('Renseignez le temps final (1 mile) pour suivre la progression.');
  }
  return { avgSpeedDeltaKmh: avgGap, shifts: rows, issues };
}
