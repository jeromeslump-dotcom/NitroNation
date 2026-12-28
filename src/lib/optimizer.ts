import type { Car, Run } from './supabase';
import { deriveAccelerationCoefficient, simulateMile, type MileSimulation } from './mileSimulator';

export type ShiftRecommendation = {
  gear: number;
  shiftRpm: number;
  afterShiftRpm: number;
  cutMs: number;
  distanceM: number;
  timeS: number;
  speedKmh: number;
};
export type CarOptimization = {
  finalDrive: number;
  gears: number[];
  launchRpm: number | null;
  launchFeedback: 'spin' | 'good' | 'wheelie' | null;
  shifts: ShiftRecommendation[];
  arrivalRpm: number;
  arrivalSpeedKmh: number;
  arrivalGear: number;
  mileTime: number;
  theoreticalTime: number;
  calibrationCoefficient: number | null;
  calibrationRun: string | null;
  referenceTime: number | null;
  notes: string[];
};

const round3=(v:number)=>Math.round(v*1000)/1000;
const round10=(v:number)=>Math.round(v/10)*10;
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;

function candidateCar(base:Car,rf:number,gears:number[]):Car {
  return {...base,final_drive:round3(rf),ratios:gears.map(round3)};
}
function evaluate(car:Car,launch:number|null,coefficient=1):MileSimulation|null {
  try {
    const result=simulateMile(car,launch,coefficient);
    return result.complete&&result.arrivalGear===Number(car.gears_count)?result:null;
  } catch { return null; }
}

export function optimizeCarSetup(car:Car,runs:Run[]):CarOptimization {
  const bestRun=[...runs].filter(r=>r.car_id===car.id&&valid(Number(r.final_time_s))&&r.car_snapshot)
    .sort((a,b)=>Number(a.final_time_s)-Number(b.final_time_s))[0]??null;
  if(!bestRun)throw new Error('Il faut un meilleur run réel avec son instantané de réglages pour lancer l’optimisation.');
  const snapshot=bestRun.car_snapshot as Partial<Car>;
  // The reference run's transmission must stay internally consistent:
  // its gear count and ratios belong to the same saved snapshot.
  const count=Number(snapshot.gears_count??car.gears_count);
  if(!Number.isInteger(count)||count<2||count>9)throw new Error('Le nombre de rapports du run de référence doit être compris entre 2 et 9.');
  const base:Car={
    ...car,
    gears_count:count,
    final_drive:valid(Number(snapshot.final_drive))?Number(snapshot.final_drive):Number(car.final_drive),
    ratios:Array.isArray(snapshot.ratios)?snapshot.ratios.map(Number):car.ratios,
    shift_time_ms:snapshot.shift_time_ms??car.shift_time_ms,
    wheel_diameter_in:snapshot.wheel_diameter_in??car.wheel_diameter_in,
    mass_kg:car.mass_kg??snapshot.mass_kg??null,
    grip_rating:car.grip_rating??snapshot.grip_rating??null,
  };
  if(!valid(Number(base.final_drive)))throw new Error('Rapport final manquant.');
  const gears=(base.ratios??[]).slice(0,count).map(Number);
  if(gears.length!==count||gears.some(v=>!valid(v)))throw new Error('Le meilleur run ne contient pas tous les rapports actifs.');
  if(gears.some((v,i)=>i>0&&v>=gears[i-1]))throw new Error('Les rapports du meilleur run ne sont pas dans un ordre décroissant.');
  const launch=bestRun.launch_rpm==null?null:Number(bestRun.launch_rpm);
  const reference=Number(bestRun.final_time_s);
  let calibration;
  try { calibration=deriveAccelerationCoefficient(base,bestRun); }
  catch(error) { throw new Error(error instanceof Error ? error.message : 'Impossible de calibrer l’accélération à partir du run de référence.'); }
  const coefficient=calibration.coefficient;
  const rawBaseline=evaluate(base,launch,1);
  const baseline=evaluate(base,launch,coefficient);
  if(!baseline||!rawBaseline)throw new Error('Le meilleur run ne peut pas être simulé avec les données actuelles. Vérifie les courbes, la masse, le diamètre de roue et les rapports.');

  // The coefficient is estimated from real acceleration intervals and then
  // applied inside every simulation step, not to the final elapsed time.
  let best={rf:Number(base.final_drive),gears:[...gears],simulation:baseline};
  const originalRf=best.rf,originalGears=[...gears];
  let simulations=1;
  let improvements=0;
  // Broad-to-fine coordinate search. Each candidate is a complete new
  // transmission (RF + all active ratios) and is run through the mile model.
  const levels=[
    {step:0.15,factors:[0.70,0.85,1,1.15,1.30]},
    {step:0.08,factors:[0.84,0.92,1,1.08,1.16]},
    {step:0.04,factors:[0.92,0.96,1,1.04,1.08]},
    {step:0.02,factors:[0.96,0.98,1,1.02,1.04]},
    {step:0.01,factors:[0.98,0.99,1,1.01,1.02]},
  ];
  for(const level of levels){
    // Two sweeps let later ratio changes unlock better RF / earlier ratios.
    for(let sweep=0;sweep<2;sweep++){
      for(let index=-1;index<count;index++){
        const center=index===-1?best.rf:best.gears[index];
        let localBest=best;
        for(const factor of level.factors){
          const rf=index===-1?round3(center*factor):best.rf;
          const nextGears=[...best.gears];
          if(index>=0)nextGears[index]=round3(center*factor);
          if(rf<originalRf*0.7||rf>originalRf*1.3)continue;
          if(nextGears.some((v,i)=>v<originalGears[i]*0.7||v>originalGears[i]*1.3))continue;
          if(nextGears.some((v,i)=>!valid(v)||(i>0&&v>=nextGears[i-1])))continue;
          const simulation=evaluate(candidateCar(base,rf,nextGears),launch,coefficient);
          simulations++;
          if(simulation&&simulation.theoreticalTimeS<localBest.simulation.theoreticalTimeS-1e-6){
            localBest={rf,gears:nextGears,simulation};
          }
        }
        if(localBest!==best)improvements++;
        best=localBest;
      }
    }
  }

  const shifts:ShiftRecommendation[]=best.simulation.shifts.map(s=>({
    gear:s.fromGear,shiftRpm:round10(s.rpmBefore),afterShiftRpm:round10(s.rpmAfter),
    cutMs:s.cutMs,distanceM:s.distanceM,timeS:s.timeS,speedKmh:s.speedKmh,
  }));
  const rawBest=evaluate(candidateCar(base,best.rf,best.gears),launch,1);
  const rawTime=rawBest?.theoreticalTimeS??best.simulation.theoreticalTimeS;
  const notes=[
    `Référence : ${bestRun.label||'meilleur run'} à ${reference.toFixed(3).replace('.',',')} s, sélectionné automatiquement parmi les runs réels.`,
    `La recherche a simulé ${simulations} configurations complètes (RF + ${count} rapports), du réglage de référence jusqu'à des ajustements plus fins. ${improvements} étapes de recherche ont amélioré le meilleur résultat trouvé.`,
    `Temps brut sans correction : ${rawTime.toFixed(3).replace('.',',')} s. Temps simulé avec accélération normalisée : ${best.simulation.theoreticalTimeS.toFixed(3).replace('.',',')} s.`,
    `Coefficient d’accélération calculé sur ${calibration.intervals} intervalle(s) réel(s) : ${coefficient.toFixed(5).replace('.',',')} (accélération moyenne mesurée ${calibration.measuredMean.toFixed(2)} m/s², théorique ${calibration.theoreticalMean.toFixed(2)} m/s²).`,
     'Le coefficient reste identique pour toutes les configurations testées et multiplie directement chaque accélération calculée. Les temps, vitesses, distances et points de passage sont recalculés avec cette correction.',
    'Le dernier rapport doit être engagé à la ligne. Toute configuration qui termine le mile sur un rapport inférieur est écartée.',
    bestRun.launch_feedback==='spin'?'Patinage signalé au départ : la simulation ne convertit pas encore la note d’adhérence en limite physique. Le premier rapport reste donc optimisé cinématiquement.':
    bestRun.launch_feedback==='wheelie'?'Cabrage signalé au départ : la simulation ne modélise pas encore le transfert de charge. Le premier rapport reste donc optimisé cinématiquement.':
    'Le retour de départ est conservé comme information, mais l’adhérence du jeu ne possède pas encore de conversion physique validée.',
    'Le lancement utilisé est celui du run de référence, uniquement pour comparer les transmissions à départ identique ; ce n’est pas un régime de lancement conseillé.',
    'Le modèle ne connaît pas encore la traînée ni la résistance au roulement : le temps estimé reste théorique et calibré, pas une garantie du temps en jeu.',
  ];
  return {
    finalDrive:best.rf,gears:best.gears,launchRpm:launch,launchFeedback:bestRun.launch_feedback??null,
    shifts,arrivalRpm:best.simulation.arrivalRpm,arrivalSpeedKmh:best.simulation.speedKmh,
    arrivalGear:best.simulation.arrivalGear,theoreticalTime:rawTime,
    mileTime:best.simulation.theoreticalTimeS,calibrationCoefficient:coefficient,
    calibrationRun:bestRun.label||'Meilleur run',referenceTime:reference,notes,
  };
}
