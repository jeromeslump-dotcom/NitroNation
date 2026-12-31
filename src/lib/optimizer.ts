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
  referenceTime: number;
  referenceRun: string;
  notes: string[];
};

const round3=(v:number)=>Math.round(v*1000)/1000;
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;

/**
 * Ratio-only recommendation. It deliberately does not estimate engine force,
 * acceleration or mile time: no measured torque/power curve is available.
 * Each upshift is designed to drop from optimal_max_rpm to optimal_min_rpm.
 */
export function optimizeCarSetup(car:Car,runs:Run[]):CarOptimization {
  const bestRun=[...runs]
    .filter(r=>r.car_id===car.id&&valid(Number(r.final_time_s))&&r.car_snapshot)
    .sort((a,b)=>Number(a.final_time_s)-Number(b.final_time_s))[0]??null;
  if(!bestRun)throw new Error('Il faut au moins un run réel enregistré avec son instantané de transmission.');
  const snapshot=bestRun.car_snapshot as Partial<Car>;
  const count=Number(snapshot.gears_count??car.gears_count);
  const ratios=(snapshot.ratios??car.ratios??[]).slice(0,count).map(Number);
  const rf=Number(snapshot.final_drive??car.final_drive);
  const min=Number(car.optimal_min_rpm),max=Number(car.optimal_max_rpm);
  if(!Number.isInteger(count)||count<2||count>9)throw new Error('Le nombre de rapports du run de référence est invalide.');
  if(ratios.length!==count||ratios.some(v=>!valid(v)))throw new Error('Le run de référence ne contient pas tous les rapports actifs.');
  if(ratios.some((v,i)=>i>0&&v>=ratios[i-1]))throw new Error('Les rapports du run de référence ne sont pas dans un ordre décroissant.');
  if(!valid(rf))throw new Error('Le rapport final du run de référence est manquant.');
  if(!valid(min)||!valid(max)||max<=min)throw new Error('Renseigne une plage de régime optimale valide dans la fiche voiture.');

  // Keep the first gear as the launch reference, then use a constant
  // ratio step so each shift at the top of the optimal band returns to its bottom.
  const step=min/max;
  const gears=ratios.map((_,i)=>round3(ratios[0]*Math.pow(step,i)));
  const shifts=gears.slice(0,-1).map((ratio,i)=>({
    gear:i+1,
    shiftRpm:max,
    afterShiftRpm:round3(max*gears[i+1]/ratio),
    cutMs:Math.max(0,Number(snapshot.shift_time_ms??car.shift_time_ms)||0)
  }));
  const measuredShifts=bestRun.shifts??[];
  const notes=[
    `Référence : ${bestRun.label||'meilleur run'} à ${Number(bestRun.final_time_s).toFixed(3).replace('.',',')} s. Les réglages de transmission proviennent de son instantané.`,
    `Les rapports sont étagés pour passer à ${Math.round(max)} tr/min et retomber à ${Math.round(min)} tr/min, soit la plage optimale enregistrée dans la fiche voiture.`,
    'Le premier rapport est conservé comme base de lancement ; les rapports suivants suivent un étagement régulier calculé à partir de la plage optimale.',
    'Le rapport final (RF) est conservé : sans mesure de régime et de vitesse de référence au rupteur exploitable pour cette configuration, le modifier donnerait une précision artificielle.',
    `Le run de référence contient ${measuredShifts.length} mesure(s) de passage. Elles servent de référence réelle, mais ne permettent pas à elles seules de déduire une force moteur ou de prédire un nouveau temps au mile.`,
    'Aucune courbe de couple ou de puissance, masse, diamètre de roue ou force théorique n’est utilisée dans cette analyse.',
    'Le temps au mile, la vitesse d’arrivée et la position des passages ne sont pas simulés : ils devront être vérifiés avec un nouveau run réel.'
  ];
  return {
    finalDrive:rf,gears,launchRpm:bestRun.launch_rpm==null?null:Number(bestRun.launch_rpm),
    launchFeedback:bestRun.launch_feedback??null,
    shifts,referenceTime:Number(bestRun.final_time_s),referenceRun:bestRun.label||'Meilleur run',notes
  };
}
