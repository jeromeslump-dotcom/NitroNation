import type { Car, Run } from './supabase';

export type ShiftRecommendation = {
  gear: number;
  shiftRpm: number;
  afterShiftRpm: number;
  cutMs: number;
};

export type CarOptimization = {
  finalDrive: number;
  gears: number[];
  launchRpm: number | null;
  launchFeedback: 'spin' | 'good' | 'wheelie' | null;
  shifts: ShiftRecommendation[];
  arrivalRpm: number | null;
  arrivalTargetRpm: number;
  mileTime: null;
  calibrationRun: string | null;
  notes: string[];
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const round10 = (value: number) => Math.round(value / 10) * 10;

type CurvePoint = { rpm: number; value: number };

function interpolate(points: CurvePoint[], rpm: number): number {
  if (!points.length) return 0;
  const sorted = [...points].filter(p => Number.isFinite(p.rpm) && Number.isFinite(p.value)).sort((a, b) => a.rpm - b.rpm);
  if (!sorted.length) return 0;
  if (rpm <= sorted[0].rpm) return sorted[0].value;
  if (rpm >= sorted[sorted.length - 1].rpm) return sorted[sorted.length - 1].value;
  for (let i = 1; i < sorted.length; i++) {
    if (rpm <= sorted[i].rpm) {
      const a = sorted[i - 1], b = sorted[i];
      const t = (rpm - a.rpm) / Math.max(1, b.rpm - a.rpm);
      return a.value + (b.value - a.value) * t;
    }
  }
  return sorted[sorted.length - 1].value;
}

function readCurves(car: Car) {
  const torque = (car.torque_curve ?? []).map(p => ({ rpm: Number(p.rpm), value: Number(p.nm) }));
  const power = (car.power_curve ?? []).map(p => ({ rpm: Number(p.rpm), value: Number(p.kw) }));
  if (torque.length < 2 || power.length < 2) throw new Error('Il faut au moins deux points valides dans chaque courbe moteur (couple et puissance).');
  return { torque, power };
}

export function optimizeCarSetup(car: Car, runs: Run[]): CarOptimization {
  const gearCount = Number(car.gears_count);
  if (!Number.isInteger(gearCount) || gearCount < 2 || gearCount > 9) throw new Error('Le nombre de rapports doit être compris entre 2 et 9.');
  const currentGears = (car.ratios ?? []).slice(0, gearCount).map(Number);
  if (currentGears.length !== gearCount || currentGears.some(r => !Number.isFinite(r) || r <= 0)) throw new Error('Renseigne tous les rapports actuellement utilisés avant de lancer le calcul.');
  const currentRf = Number(car.final_drive);
  if (!Number.isFinite(currentRf) || currentRf <= 0) throw new Error('Le rapport final actuel (RF) est manquant.');
  const { torque, power } = readCurves(car);
  const latest = [...runs].filter(r => r.car_id === car.id && r.car_snapshot)
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())[0] ?? null;

  const curveMaxRpm = Math.min(
    Math.max(...torque.map(p => p.rpm)),
    Math.max(...power.map(p => p.rpm)),
  );
  const ecuLimit = Number(car.max_ecu_rpm ?? latest?.car_snapshot?.max_ecu_rpm ?? curveMaxRpm);
  const limiter = Math.min(ecuLimit, curveMaxRpm);
  if (!Number.isFinite(limiter) || limiter < 3000) throw new Error('Le régime maximal ECU ou les courbes moteur ne permettent pas un calcul fiable.');

  const maxTorque = Math.max(...torque.map(p => p.value));
  const maxPower = Math.max(...power.map(p => p.value));
  const scanMin = Math.max(1500, Math.min(...torque.map(p => p.rpm)), Math.min(...power.map(p => p.rpm)));
  let sweetRpm = scanMin;
  let sweetScore = -Infinity;
  for (let rpm = round10(scanMin); rpm <= limiter - 100; rpm += 10) {
    const score = 0.42 * interpolate(torque, rpm) / Math.max(maxTorque, 1)
      + 0.58 * interpolate(power, rpm) / Math.max(maxPower, 1);
    if (score > sweetScore) { sweetScore = score; sweetRpm = rpm; }
  }

  const shiftRpm = round10(limiter - 100);
  const postShiftTarget = round10(clamp(sweetRpm, limiter * 0.78, limiter * 0.9));
  const targetDrop = clamp(postShiftTarget / shiftRpm, 0.68, 0.92);

  const feedback = latest?.launch_feedback ?? null;
  const launchRpmMeasured = latest?.launch_rpm == null ? null : Number(latest.launch_rpm);
  const notes: string[] = [];
  const gears = [...currentGears];

  // First gear is handled independently: a reported spin or wheelie reduces
  // launch demand; the other ratios are rebuilt from the engine's useful band.
  if (feedback === 'spin') {
    gears[0] = round3(clamp(currentGears[0] * 0.96, 0.4, 5));
    notes.push('Patinage détecté sur le dernier run : première raccourcie de 4 % pour réduire le couple transmis au départ.');
  } else if (feedback === 'wheelie') {
    gears[0] = round3(clamp(currentGears[0] * 0.94, 0.4, 5));
    notes.push('Cabrage détecté : première raccourcie de 6 % et régime de lancement conseillé réduit.');
  } else if (feedback === 'good') {
    notes.push('Départ enregistré comme bon : la première est conservée pour ne pas dégrader le lancement.');
  } else {
    notes.push('Aucun retour patinage/cabrage disponible sur le dernier run : première conservée.');
  }

  // Final gear is calibrated to the measured mile-arrival RPM first.
  // RF is deliberately held constant because changing it also changes launch
  // torque in every gear; the first gear has its own launch-feedback correction.
  let finalDrive = currentRf;
  let arrivalRpm: number | null = null;
  const measuredArrival = latest?.arrival_rpm == null ? null : Number(latest.arrival_rpm);
  const snapshot = latest?.car_snapshot;
  const oldLastGear = Number(snapshot?.ratios?.[gearCount - 1] ?? currentGears[gearCount - 1]);
  const oldRf = Number(snapshot?.final_drive ?? currentRf);
  const arrivalTargetRpm = round10(limiter - 100);
  let targetLastGear: number | null = null;

  if (measuredArrival && measuredArrival > 0 && oldLastGear > 0 && oldRf > 0) {
    targetLastGear = round3(clamp(oldLastGear * (arrivalTargetRpm / measuredArrival) * (oldRf / currentRf), 0.4, 5));
    notes.push('Dernier rapport recalibré à partir du régime réellement mesuré à la ligne, sans modifier le RF qui agit aussi sur le départ.');
  } else {
    notes.push('Régime réel d’arrivée absent : dernier rapport et RF conservés comme références, sans correction spéculative.');
  }

  if (targetLastGear !== null && targetLastGear < gears[0]) {
    // Spread the available ratio range evenly in logarithmic space so the
    // intermediate gears do not inherit arbitrary jumps from the old setup.
    const step = Math.pow(targetLastGear / gears[0], 1 / (gearCount - 1));
    for (let i = 1; i < gearCount - 1; i++) gears[i] = round3(gears[0] * Math.pow(step, i));
    gears[gearCount - 1] = targetLastGear;
    arrivalRpm = round10(measuredArrival! * (finalDrive / oldRf) * (gears[gearCount - 1] / oldLastGear));
  } else {
    // Without arrival calibration, use the useful engine band to space the
    // remaining ratios while preserving a descending gearbox.
    for (let i = 1; i < gearCount; i++) gears[i] = round3(gears[i - 1] * targetDrop);
    if (gears.some(r => r < 0.4 || r > 5)) throw new Error('L’étagement calculé sort de la plage de ratios autorisée.');
  }

  for (let i = 1; i < gearCount; i++) {
    if (gears[i] >= gears[i - 1]) throw new Error('Les rapports calculés ne sont pas strictement décroissants.');
  }

  const cutMs = Number(car.shift_time_ms ?? snapshot?.shift_time_ms ?? 0);
  const calculatedShiftRpm = round10(limiter - 100 - Math.max(0, cutMs) * 0.2);
  const shifts: ShiftRecommendation[] = gears.slice(0, -1).map((ratio, index) => {
    const next = gears[index + 1];
    // The target RPM is bounded by the vehicle-specific ECU and the measured
    // curve endpoint. Shift cut is surfaced as a real interruption cost.
    const before = Math.min(calculatedShiftRpm, limiter - 50);
    return {
      gear: index + 1,
      shiftRpm: before,
      afterShiftRpm: round10(before * next / ratio),
      cutMs,
    };
  });

  if (latest?.launch_feedback === 'spin' && launchRpmMeasured) {
    notes.push(`Régime de lancement conseillé : baisse de 5 % par rapport aux ${round10(launchRpmMeasured)} tr/min mesurés.`);
  }
  if (cutMs > 0) notes.push(`Chaque passage intègre une coupure de ${Math.round(cutMs)} ms ; elle pénalise le temps total et doit être conservée dans les comparaisons.`);
  notes.push('Temps au mile estimé indisponible : les données actuelles ne contiennent ni masse, ni traînée, ni adhérence permettant une simulation temporelle honnête.');

  return {
    finalDrive,
    gears,
    launchRpm: launchRpmMeasured && feedback === 'spin' ? round10(launchRpmMeasured * 0.95)
      : launchRpmMeasured && feedback === 'wheelie' ? round10(launchRpmMeasured * 0.92)
      : launchRpmMeasured,
    launchFeedback: feedback,
    shifts,
    arrivalRpm,
    arrivalTargetRpm,
    mileTime: null,
    calibrationRun: latest?.label ?? null,
    notes,
  };
}
