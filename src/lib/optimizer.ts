import type { Car, Run } from './supabase';

export type ShiftRecommendation = { gear:number; shiftRpm:number; afterShiftRpm:number; cutMs:number };
export type GearAnalysisRow = { gear:number; rb:number; rf:number; dt:number; rpmAfter:number|null; vmax:number };
export type RunComparison = { reference:Run; test:Run; timeDelta:number|null; vmaxDelta:number|null };
export type CarOptimization = {
  finalDrive:number; referenceFinalDrive:number; gears:number[]; rows:GearAnalysisRow[];
  launchRpm:number|null; launchFeedback:'spin'|'good'|'wheelie'|null;
  shifts:ShiftRecommendation[]; referenceTime:number; referenceRun:string;
  measuredVmax:number; targetVmax:number; comparison:RunComparison|null; notes:string[];
};
const round3=(v:number)=>Math.round(v*1000)/1000;
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const num=(v:unknown)=>typeof v==='number'?v:Number(v);
const snapshotOf=(r:Run)=>r.car_snapshot as Partial<Car>|undefined;
const sameBox=(a:Run,b:Run)=>{
  const x=snapshotOf(a),y=snapshotOf(b);
  return !!x&&!!y&&Number(x.final_drive)===Number(y.final_drive)&&
    JSON.stringify(x.ratios??[])===JSON.stringify(y.ratios??[])&&Number(x.gears_count)===Number(y.gears_count);
};

/** Calibre la nouvelle transmission sur la Vmax réellement mesurée du run de référence. */
export function optimizeCarSetup(car:Car,runs:Run[],targetVmax:number):CarOptimization {
  const carRuns=runs.filter(r=>r.car_id===car.id&&valid(num(r.final_time_s))&&r.car_snapshot);
  if(!carRuns.length)throw new Error('Il faut au moins un run réel enregistré avec son instantané de transmission.');
  const ordered=[...carRuns].sort((a,b)=>String(a.created_at??'').localeCompare(String(b.created_at??'')));
  const latest=ordered[ordered.length-1];
  const olderDifferentBox=ordered.slice(0,-1).filter(r=>!sameBox(latest,r));
  const referencePool=olderDifferentBox.length?olderDifferentBox:carRuns;
  const bestRun=[...referencePool].sort((a,b)=>num(a.final_time_s)-num(b.final_time_s))[0]??null;
  if(!bestRun)throw new Error('Il faut au moins un run réel enregistré avec son instantané de transmission.');
  const snapshot=snapshotOf(bestRun)!;
  const count=num(snapshot.gears_count??car.gears_count);
  const ratios=(snapshot.ratios??car.ratios??[]).slice(0,count).map(num);
  const oldRf=num(snapshot.final_drive??car.final_drive);
  const measuredVmax=num(bestRun.vmax_kmh);
  const min=num(car.optimal_min_rpm),max=num(car.optimal_max_rpm);
  if(!Number.isInteger(count)||count<2||count>9)throw new Error('Le nombre de rapports du run de référence est invalide.');
  if(ratios.length!==count||ratios.some(v=>!valid(v)))throw new Error('Le run de référence ne contient pas tous les rapports actifs.');
  if(ratios.some((v,i)=>i>0&&v>=ratios[i-1]))throw new Error('Les rapports du run de référence ne sont pas dans un ordre décroissant.');
  if(!valid(oldRf))throw new Error('Le rapport final du run de référence est manquant.');
  if(!valid(measuredVmax))throw new Error('La Vmax réelle du run de référence est manquante : impossible de calibrer le RF.');
  if(!valid(targetVmax))throw new Error('Renseigne une Vmax souhaitée dans l’onglet Démultiplication.');
  if(!valid(min)||!valid(max)||max<=min)throw new Error('Renseigne une plage de régime optimale valide dans la fiche voiture.');

  const step=min/max;
  const gears=ratios.map((_,i)=>round3(ratios[0]*Math.pow(step,i)));
  const oldLastRb=ratios[count-1],newLastRb=gears[count-1];
  // Conserve la démultiplication totale réelle du dernier rapport comme référence,
  // puis la corrige proportionnellement à l'écart entre Vmax mesurée et souhaitée.
  const referenceLastDt=oldRf*oldLastRb;
  const targetLastDt=referenceLastDt*measuredVmax/targetVmax;
  const rf=targetLastDt/newLastRb;
  if(rf<1||rf>5)throw new Error(`La Vmax cible demanderait un RF de ${rf.toFixed(3).replace('.',',')}, hors limites du jeu (1 à 5). Réduis ou augmente la Vmax cible.`);
  if(gears.some(v=>v<0.4||v>5))throw new Error('Un rapport RB calculé sort des limites du jeu (0,4 à 5).');

  const referenceSpeed=measuredVmax*referenceLastDt/25;
  const rows:GearAnalysisRow[]=gears.map((rb,i)=>{
    const dt=rb*rf,previousDt=i===0?null:gears[i-1]*rf;
    return {gear:i+1,rb,rf,dt,rpmAfter:i===0||previousDt===null?null:round3(max*dt/previousDt),vmax:referenceSpeed*25/dt};
  });
  const shifts=rows.slice(0,-1).map((row,i)=>({
    gear:i+1,shiftRpm:max,afterShiftRpm:rows[i+1].rpmAfter??min,
    cutMs:Math.max(0,num(snapshot.shift_time_ms??car.shift_time_ms)||0)
  }));

  const prior=olderDifferentBox.length?olderDifferentBox.sort((a,b)=>num(a.final_time_s)-num(b.final_time_s))[0]??null:null;
  const comparison=prior?{
    reference:prior,test:latest,
    timeDelta:valid(num(latest.final_time_s))&&valid(num(prior.final_time_s))?num(latest.final_time_s)-num(prior.final_time_s):null,
    vmaxDelta:valid(num(latest.vmax_kmh))&&valid(num(prior.vmax_kmh))?num(latest.vmax_kmh)-num(prior.vmax_kmh):null
  }:null;

  const notes=[
    `Référence : ${bestRun.label||'meilleur run'} — ${num(bestRun.final_time_s).toFixed(3).replace('.',',')} s et ${measuredVmax.toFixed(1).replace('.',',')} km/h.`,
    `RF recalculé à partir de la Vmax réelle : ${oldRf.toFixed(3)} × (${measuredVmax.toFixed(1)} ÷ ${targetVmax.toFixed(1)}) puis correction de l'écart de RB du dernier rapport.`,
    `Objectif : ${targetVmax>measuredVmax?'augmenter':targetVmax<measuredVmax?'réduire':'conserver'} la Vmax de ${measuredVmax.toFixed(1).replace('.',',')} à ${targetVmax.toFixed(1).replace('.',',')} km/h.`,
    `Les rapports sont étagés pour passer à ${Math.round(max)} tr/min et retomber vers ${Math.round(min)} tr/min.`,
    'La Vmax affichée dans le tableau est une estimation calibrée sur la Vmax réelle du run ; elle doit être vérifiée en jeu.',
    'Le temps au mile ne peut pas être prédit de façon fiable avec les seules données disponibles. Il sera évalué après le prochain run, par comparaison avec un run antérieur utilisant une autre boîte.'
  ];
  return {finalDrive:rf,referenceFinalDrive:oldRf,gears,rows,launchRpm:bestRun.launch_rpm==null?null:num(bestRun.launch_rpm),launchFeedback:bestRun.launch_feedback??null,
    shifts,referenceTime:num(bestRun.final_time_s),referenceRun:bestRun.label||'Meilleur run',measuredVmax,targetVmax,comparison,notes};
}