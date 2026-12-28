import type { Car, Run } from './supabase';
import { simulateMile, type MileSimulation } from './mileSimulator';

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
function evaluate(car:Car,launch:number|null):MileSimulation|null {
  try {
    const result=simulateMile(car,launch);
    return result.complete&&result.arrivalGear===Number(car.gears_count)?result:null;
  } catch { return null; }
}

export function optimizeCarSetup(car:Car,runs:Run[]):CarOptimization {
  const count=Number(car.gears_count);
  if(!Number.isInteger(count)||count<2||count>9)throw new Error('Le nombre de rapports doit être compris entre 2 et 9.');
  const bestRun=[...runs].filter(r=>r.car_id===car.id&&valid(Number(r.final_time_s))&&r.car_snapshot)
    .sort((a,b)=>Number(a.final_time_s)-Number(b.final_time_s))[0]??null;
  if(!bestRun)throw new Error('Il faut un meilleur run réel avec son instantané de réglages pour lancer l’optimisation.');
  const snapshot=bestRun.car_snapshot as Partial<Car>;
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
  const baseline=evaluate(base,launch);
  if(!baseline)throw new Error('Le meilleur run ne peut pas être simulé avec les données actuelles. Vérifie les courbes, la masse, le diamètre de roue et les rapports.');

  // A single empirical coefficient is derived from the best real run and kept
  // constant for every candidate. It changes displayed time, never physics.
  const coefficient=reference/baseline.theoreticalTimeS;
  let best={rf:Number(base.final_drive),gears:[...gears],simulation:baseline};
  const originalRf=best.rf,originalGears=[...gears];
  const steps=[0.08,0.04,0.02,0.01];
  for(const step of steps){
    for(let index=-1;index<count;index++){
      const center=index===-1?best.rf:best.gears[index];
      const factors=[1-step,1-step/2,1,1+step/2,1+step];
      let localBest=best;
      for(const factor of factors){
        const rf=index===-1?round3(center*factor):best.rf;
        const nextGears=[...best.gears];
        if(index>=0)nextGears[index]=round3(center*factor);
        if(rf<originalRf*0.7||rf>originalRf*1.3)continue;
        if(nextGears.some((v,i)=>v<originalGears[i]*0.7||v>originalGears[i]*1.3))continue;
        if(nextGears.some((v,i)=>!valid(v)||(i>0&&v>=nextGears[i-1])))continue;
        const simulation=evaluate(candidateCar(base,rf,nextGears),launch);
        if(simulation&&simulation.theoreticalTimeS<localBest.simulation.theoreticalTimeS){
          localBest={rf,gears:nextGears,simulation};
        }
      }
      best=localBest;
    }
  }

  const shifts:ShiftRecommendation[]=best.simulation.shifts.map(s=>({
    gear:s.fromGear,shiftRpm:round10(s.rpmBefore),afterShiftRpm:round10(s.rpmAfter),
    cutMs:s.cutMs,distanceM:s.distanceM,timeS:s.timeS,speedKmh:s.speedKmh,
  }));
  const notes=[
    `Référence : ${bestRun.label||'meilleur run'} à ${reference.toFixed(3).replace('.',',')} s, sélectionné automatiquement parmi les runs réels.`,
    `Recherche par simulations successives : RF et chaque rapport ont été testés autour des réglages du meilleur run, avec plusieurs niveaux de précision.`,
    `Temps brut simulé : ${best.simulation.theoreticalTimeS.toFixed(3).replace('.',',')} s. Coefficient de calibration constant : ${coefficient.toFixed(5).replace('.',',')} ; temps corrigé : ${(best.simulation.theoreticalTimeS*coefficient).toFixed(3).replace('.',',')} s.`,
    'Le coefficient est calculé sur le meilleur run et appliqué à tous les candidats ; il ne modifie ni les vitesses, ni les distances, ni les régimes.',
    'Le simulateur exige que le dernier rapport soit engagé à la ligne. Les propositions qui ne passent pas tous les rapports sont écartées.',
    bestRun.launch_feedback==='spin'?'Patinage signalé au départ : la simulation ne convertit pas encore la note d’adhérence en limite physique. La première est donc optimisée cinématiquement, sans prétendre prédire le patinage.':
    bestRun.launch_feedback==='wheelie'?'Cabrage signalé au départ : la simulation ne modélise pas encore le transfert de charge. La première est optimisée cinématiquement, sans prétendre prédire le cabrage.':
    'Le retour de départ est conservé comme information, mais l’adhérence du jeu ne possède pas encore de conversion physique validée.',
    'Le modèle actuel ne connaît pas la traînée ni la résistance au roulement : le temps reste une estimation théorique calibrée, pas une garantie du temps en jeu.',
  ];
  return {
    finalDrive:best.rf,gears:best.gears,launchRpm:launch,launchFeedback:bestRun.launch_feedback??null,
    shifts,arrivalRpm:best.simulation.arrivalRpm,arrivalSpeedKmh:best.simulation.speedKmh,
    arrivalGear:best.simulation.arrivalGear,theoreticalTime:best.simulation.theoreticalTimeS,
    mileTime:best.simulation.theoreticalTimeS*coefficient,calibrationCoefficient:coefficient,
    calibrationRun:bestRun.label||'Meilleur run',referenceTime:reference,notes,
  };
}
